import { describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { sseData } from "./api/client";
import { suggestedAnswers } from "./components/AnswerForm";
import { ActivityItem } from "./components/Transcript";
import { ago, firstLine, isConversation, kindOf, openReply, shortId, targetText, waitReason, where } from "./components/bits";
import { parseRepos } from "./pages/NewTask";
import type { Activity } from "./api/types";

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

async function collect(chunks: string[]): Promise<string[]> {
  const out: string[] = [];
  for await (const d of sseData(stream(chunks))) out.push(d);
  return out;
}

describe("server-sent events", () => {
  it("joins events split across chunks and skips keep-alives", async () => {
    const got = await collect([
      'id: 1\nevent: activity\ndata: {"seq":1}\n\n:\n\nid: 2\nda',
      'ta: {"seq":2}\r\n\r\n',
    ]);
    expect(got).toEqual(['{"seq":1}', '{"seq":2}']);
  });
});

describe("words", () => {
  it("names targets as ofr does", () => {
    expect(targetText({})).toBe("the foreman");
    expect(targetText({ worker: "triage" })).toBe("worker triage");
    expect(targetText({ stage: "review" })).toBe("stage review");
  });

  it("shortens ids and prompts", () => {
    expect(shortId("16f7f6c2-b947-4a1e-9c0d-1234567890ab")).toBe("16f7f6c2b947");
    expect(firstLine("Fix the test\nwith details")).toBe("Fix the test…");
    expect(firstLine("short")).toBe("short");
  });

  it("says how long ago", () => {
    const now = Date.parse("2026-12-14T12:00:00Z");
    expect(ago("2026-12-14T11:59:30Z", now)).toBe("30s ago");
    expect(ago("2026-12-14T09:00:00Z", now)).toBe("3h ago");
  });
});

describe("forms", () => {
  it("offers a gate's quoted answers as buttons", () => {
    expect(suggestedAnswers("'approved' or 'rejected'")).toEqual(["approved", "rejected"]);
    expect(suggestedAnswers(undefined)).toEqual([]);
    expect(suggestedAnswers("free text")).toEqual([]);
  });

  it("reads launch repositories like ofr run --repo", () => {
    expect(parseRepos("acme/app\n\ngithub:acme/docs\n")).toEqual([
      { owner: "acme", name: "app" },
      { owner: "acme", name: "docs", codeForge: "github" },
    ]);
    expect(parseRepos("acme")).toMatch(/not a repository/);
    expect(parseRepos("a/b/c")).toMatch(/not a repository/);
  });
});

describe("transcript", () => {
  const base = { schema: 1, seq: 1, time: "2026-12-14T12:00:00Z", factory: "f", task: "t" };

  it("shows agent text as text, never as HTML", () => {
    const a = { ...base, kind: "message", text: "<img src=x onerror=alert(1)> hello" } as Activity;
    const { container } = render(<ActivityItem a={a} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/hello/).textContent).toContain("<img");
  });

  it("names kinds it does not know", () => {
    const a = { ...base, kind: "task_recovered" } as unknown as Activity;
    render(<ActivityItem a={a} />);
    expect(screen.getByText("task recovered")).toBeTruthy();
  });
});

import { boardColumns } from "./pages/Tasks";
import { integrationsFrom, sourceOf } from "./pages/Integrations";
import { lastWeek, parsePayload } from "./pages/Automations";
import { recentRejections, spentToday, waitingOnYou } from "./pages/Home";
import { Conversation, stagesReached } from "./pages/Task";
import { settle, subagents, working } from "./subagents";
import type { DeliveryView, RunState, TaskView } from "./api/types";

function task(id: string, state: RunState, extra: Partial<TaskView> = {}): TaskView {
  return { id, factory: "f", target: {}, prompt: id, state, createdAt: "2026-12-14T10:00:00Z", runs: [], ...extra };
}

describe("task board", () => {
  const now = new Date("2026-12-14T18:00:00");
  const today = new Date("2026-12-14T12:00:00").toISOString();
  const q = { id: "q", task: "talk", run: "r", stage: "review", gate: "approval", prompt: "?", openedAt: "" };
  const tasks = [
    task("new", "INPROGRESS", { stage: "review" }),
    task("talk", "BLOCKED", { stage: "review", questions: [q] }),
    task("chat", "INPROGRESS"),
    task("mid", "INPROGRESS", { stage: "implement" }),
    task("broke", "ERROR", { stage: "implement", finishedAt: today }),
    task("done", "SUCCEEDED", { stage: "handoff", finishedAt: today }),
    task("old", "SUCCEEDED", {
      finishedAt: "2026-12-01T10:00:00Z",
      runs: [{ id: "r", task: "old", worker: "w", state: "SUCCEEDED", createdAt: "", stage: "triage" }],
    }),
  ];

  it("puts one factory's tasks in a column per stage, oldest stages first", () => {
    const { columns, hidden } = boardColumns(tasks, true, now);
    expect(columns.map((c) => [c.name, c.tasks.map((t) => t.id).join(",")])).toEqual([
      ["With the foreman", "chat"],
      ["triage", ""],
      ["implement", "mid,broke"],
      ["review", "new,talk"],
      ["Ended today", "done"],
    ]);
    expect(hidden).toBe(1);
  });

  it("uses states as columns without a blueprint", () => {
    const { columns } = boardColumns(tasks, false, now);
    expect(columns.map((c) => [c.name, c.tasks.length])).toEqual([
      ["Queued", 0],
      ["Working", 3],
      ["Waiting on you", 1],
      ["Ended today", 2],
    ]);
  });
});

describe("inbox", () => {
  it("counts only blocked tasks with an unanswered question", () => {
    const q = { id: "q", task: "a", run: "r", stage: "s", prompt: "?", openedAt: "" };
    const got = waitingOnYou([
      task("a", "BLOCKED", { questions: [q] }),
      task("b", "BLOCKED", { questions: [{ ...q, answer: "yes" }] }),
    ]);
    expect(got.map((t) => t.id)).toEqual(["a"]);
  });

  it("adds up today's spend and finds today's rejections", () => {
    const now = new Date("2026-12-14T18:00:00");
    const run = (c: number) => ({ id: "r", task: "", worker: "w", state: "SUCCEEDED" as RunState, createdAt: "", costUsd: c });
    const today = task("t", "SUCCEEDED", { createdAt: new Date("2026-12-14T09:00:00").toISOString(), runs: [run(1.5), run(0.25)] });
    const before = task("y", "SUCCEEDED", { createdAt: new Date("2026-12-13T09:00:00").toISOString(), runs: [run(9)] });
    expect(spentToday([today, before], now)).toBeCloseTo(1.75);
    const d = (outcome: DeliveryView["outcome"], at: string) =>
      ({ id: at, factory: "f", source: "webhooks/ci", receivedAt: at, key: "k", outcome, status: 401 }) as DeliveryView;
    const nowMs = Date.parse("2026-12-14T18:00:00Z");
    expect(recentRejections([d("rejected", "2026-12-14T10:00:00Z"), d("rejected", "2026-12-12T10:00:00Z"), d("accepted", "2026-12-14T11:00:00Z")], nowMs)).toHaveLength(1);
  });
});

describe("integrations", () => {
  it("reads the source from an ingress path", () => {
    expect(sourceOf("/hooks/ofr-dev/webhooks/ci-alerts")).toBe("webhooks/ci-alerts");
    expect(sourceOf("/hooks/slack")).toBe("slack");
  });

  it("groups event triggers by where they come from, with the last delivery", () => {
    const got = integrationsFrom([
      {
        name: "ofr-dev",
        automations: [
          { name: "nightly", enabled: true, target: {}, triggers: [{ provider: "schedule", event: "cron_fired", cron: "0 3 * * *" }] },
          { name: "mention", enabled: true, target: {}, triggers: [{ provider: "slack", event: "app_mention", path: "/hooks/slack" }] },
          { name: "dm", enabled: true, target: {}, triggers: [{ provider: "slack", event: "message_im", path: "/hooks/slack" }] },
          { name: "ci", enabled: true, target: {}, triggers: [{ provider: "webhook", event: "received", path: "/hooks/ofr-dev/webhooks/ci", url: "https://x/hooks/ofr-dev/webhooks/ci" }] },
        ],
        deliveries: [
          { id: "1", factory: "ofr-dev", source: "webhooks/ci", receivedAt: "2026-12-14T10:00:00Z", key: "k", outcome: "rejected", status: 401 },
        ],
      },
    ]);
    const slack = got.find((i) => i.key === "slack")!;
    expect(slack.endpoints).toHaveLength(1);
    expect(slack.endpoints[0].events).toEqual(["app_mention", "message_im"]);
    expect(slack.endpoints[0].last).toBeUndefined();
    const hooks = got.find((i) => i.key === "webhooks")!;
    expect(hooks.endpoints[0].url).toBe("https://x/hooks/ofr-dev/webhooks/ci");
    expect(hooks.endpoints[0].last?.status).toBe(401);
    expect(got.find((i) => i.key === "github")!.endpoints).toEqual([]);
  });
});

describe("automations and tasks", () => {
  it("takes an empty payload or JSON", () => {
    expect(parsePayload("  ")).toEqual({});
    expect(parsePayload('{"a":1}')).toEqual({ payload: { a: 1 } });
    expect(parsePayload("{nope")).toMatch(/not JSON/);
  });

  it("lists the stages a task reached, once each", () => {
    const r = (at: string, stage?: string) => ({ id: "r", task: "", worker: "w", state: "SUCCEEDED" as RunState, createdAt: at, stage });
    expect(stagesReached([r("4", "handoff"), r("1", "triage"), r("2"), r("3", "implement"), r("5", "triage")])).toEqual([
      "triage",
      "implement",
      "handoff",
    ]);
  });
});

describe("task conversation", () => {
  it("shows the prompt, agent messages, folded tool calls and the result", () => {
    const base = { schema: 1, time: "2026-12-14T10:00:00Z", factory: "f", task: "t", run: "r1" };
    const items = [
      { ...base, seq: 1, kind: "message", text: "Looking at it" },
      { ...base, seq: 2, kind: "tool_call", id: "x", name: "Bash", input: {} },
      { ...base, seq: 3, kind: "tool_result", id: "x", output: "ok" },
      { ...base, seq: 4, kind: "result", is_error: false, text: "Fixed it", cost_usd: 0.5 },
    ] as Activity[];
    const t = task("t", "INPROGRESS", {
      prompt: "Fix the bug",
      runs: [{ id: "r1", task: "t", worker: "foreman", state: "INPROGRESS", createdAt: "" }],
    });
    render(<Conversation task={t} items={items} />);
    expect(screen.getByText("Fix the bug")).toBeTruthy();
    expect(screen.getByText("Looking at it")).toBeTruthy();
    expect(screen.getByText("Worked · 1 tool call")).toBeTruthy();
    expect(screen.getByText("Fixed it")).toBeTruthy();
    expect(screen.getByText(/foreman finished · \$0.50/)).toBeTruthy();
  });

  it("renders a closed work group as its summary line alone, and pairs calls with results when opened", () => {
    const base = { schema: 1, time: "2026-12-14T10:00:00Z", factory: "f", task: "t", run: "r1" };
    const items = [
      { ...base, seq: 1, kind: "tool_call", id: "a", name: "Bash", input: { command: "ls -la" } },
      { ...base, seq: 2, kind: "tool_result", id: "a", output: "" },
      { ...base, seq: 3, kind: "tool_call", id: "b", name: "TodoWrite", input: {} },
      { ...base, seq: 4, kind: "tool_result", id: "b", output: "done" },
    ] as Activity[];
    const t = task("t", "INPROGRESS", { runs: [{ id: "r1", task: "t", worker: "foreman", state: "INPROGRESS", createdAt: "" }] });
    const { container } = render(<Conversation task={t} items={items} />);
    expect(container.querySelectorAll("pre").length).toBe(0);
    const details = container.querySelector("details.worked") as HTMLDetailsElement;
    act(() => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(container.querySelectorAll(".tool-step").length).toBe(2);
    expect(screen.getByText("ls -la")).toBeTruthy();
    expect(screen.queryByText("Tool result")).toBeNull();
    expect(container.querySelectorAll("pre").length).toBe(0);
  });

  it("shows each subagent once, as a card holding its own work, apart from the foreman's", () => {
    const base = { schema: 1, time: "2026-12-14T10:00:00Z", factory: "f", task: "t", run: "r1" };
    const items = [
      { ...base, seq: 1, kind: "tool_call", id: "A", name: "Agent", input: { description: "Port renderer" } },
      { ...base, seq: 2, kind: "subagent", id: "A", status: "running", description: "Port renderer" },
      { ...base, seq: 3, kind: "message", text: "Started the port in the background" },
      { ...base, seq: 4, kind: "result", is_error: false, text: "Started the port in the background" },
      { ...base, seq: 5, kind: "message", text: "Reading renderer.ts", agent: "A" },
      { ...base, seq: 6, kind: "tool_call", id: "b", name: "Bash", input: { command: "npm test" }, agent: "A" },
      { ...base, seq: 7, kind: "subagent", id: "A", status: "running", activity: "Running npm test" },
      { ...base, seq: 8, kind: "subagent", id: "A", status: "completed", summary: "Opened PR 6" },
      { ...base, seq: 9, kind: "message", text: "PR 6 is ready" },
      { ...base, seq: 10, kind: "result", is_error: false, text: "PR 6 is ready", unprompted: true },
    ] as Activity[];
    const t = task("t", "BLOCKED", { runs: [{ id: "r1", task: "t", worker: "foreman", state: "BLOCKED", createdAt: "" }] });
    const { container } = render(<Conversation task={t} items={items} />);
    expect(container.querySelectorAll("details.subagent").length).toBe(1);
    expect(screen.getByText("Port renderer")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("Opened PR 6")).toBeTruthy();
    // The subagent's own words stay in its card until it is opened.
    expect(screen.queryByText("Reading renderer.ts")).toBeNull();
    expect(screen.getByText("PR 6 is ready")).toBeTruthy();
    expect(screen.getByText(/took by itself, after background work ended/)).toBeTruthy();
  });

  it("tracks subagents' state, and stops those of a run that ended", () => {
    const base = { schema: 1, time: "2026-12-14T10:00:00Z", factory: "f", task: "t", run: "r1" };
    const items = [
      { ...base, seq: 1, kind: "tool_call", id: "A", name: "Agent", input: { description: "Bench" } },
      { ...base, seq: 2, kind: "message", text: "on it", agent: "A" },
      { ...base, seq: 3, kind: "subagent", id: "B", status: "running", description: "Docs" },
      { ...base, seq: 4, kind: "subagent", id: "B", status: "running", activity: "Writing" },
    ] as Activity[];
    const got = subagents(items);
    expect(got.map((s) => [s.id, s.description, s.status, s.activity, s.items.length])).toEqual([
      ["A", "Bench", "running", undefined, 1],
      ["B", "Docs", "running", "Writing", 0],
    ]);
    expect(working(got).length).toBe(2);
    const settled = settle(got, [{ id: "r1", task: "t", worker: "foreman", state: "SUCCEEDED", createdAt: "" }]);
    expect(working(settled)).toEqual([]);
  });

  it("counts an automation's last 7 days of tasks", () => {
    const now = Date.parse("2026-12-14T18:00:00Z");
    const by = (id: string, state: RunState, at: string) =>
      task(id, state, { factory: "f", createdAt: at, trigger: { automation: "nightly" } });
    const got = lastWeek(
      [by("a", "SUCCEEDED", "2026-12-14T03:00:00Z"), by("b", "FAILED", "2026-12-12T03:00:00Z"), by("c", "SUCCEEDED", "2026-11-01T03:00:00Z")],
      "f",
      "nightly",
      now,
    );
    expect(got).toEqual({ runs: 2, done: 1, last: "2026-12-14T03:00:00Z" });
  });
});

describe("talking to the foreman", () => {
  const reply = { id: "y", task: "c", run: "r", kind: "reply" as const, stage: "", prompt: "Which way?", openedAt: "" };
  const root = { id: "r", task: "c", worker: "foreman", state: "BLOCKED" as const, createdAt: "" };

  it("tells a reply from a gate or a decision, also from an older ofrd", () => {
    expect(kindOf({ ...reply, kind: undefined, gate: "approval" })).toBe("gate");
    expect(kindOf({ ...reply, kind: undefined })).toBe("decision");
    const t = task("c", "BLOCKED", { questions: [reply], runs: [root] });
    expect(openReply(t)?.id).toBe("y");
    expect(waitReason(t)).toBe("Your turn");
    expect(where(t)).toBe("foreman");
  });

  it("knows which tasks are conversations, as ofrd decides", () => {
    const by = (trigger?: TaskView["trigger"]) => task("c", "INPROGRESS", { runs: [root], trigger });
    expect(isConversation(by(), "foreman")).toBe(true);
    expect(isConversation(by({ automation: "nightly", schedule: "n" }), "foreman")).toBe(false);
    const thread = { integration: "slack", channel: "C", thread: "1", message: "1" };
    expect(isConversation(by({ automation: "m", provider: "slack", thread }), "foreman")).toBe(true);
    expect(isConversation(by(), "helper")).toBe(false);
  });

  it("shows your messages and how the conversation ended", () => {
    const base = { schema: 1, time: "2026-12-14T10:00:00Z", factory: "f", task: "c", run: "r" };
    const items = [
      { ...base, seq: 1, kind: "message", text: "Which way?" },
      { ...base, seq: 2, kind: "your_turn", question: "y", message: "Which way?" },
      { ...base, seq: 3, kind: "user_message", text: "Events API", by: "vishnu" },
      { ...base, seq: 4, kind: "user_message", text: "and tests", by: "vishnu", queued: true },
      { ...base, seq: 5, kind: "conversation_ended", by: "foreman", summary: "Built it" },
    ] as Activity[];
    render(<Conversation task={task("c", "SUCCEEDED", { runs: [root] })} items={items} />);
    expect(screen.getByText("Events API")).toBeTruthy();
    expect(screen.getByText(/for the foreman's next turn/)).toBeTruthy();
    expect(screen.getByText("The foreman ended the task")).toBeTruthy();
    expect(screen.getByText("Built it")).toBeTruthy();
  });
});
