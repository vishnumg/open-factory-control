import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { sseData } from "./api/client";
import { suggestedAnswers } from "./components/AnswerForm";
import { ActivityItem } from "./components/Transcript";
import { ago, firstLine, shortId, targetText } from "./components/bits";
import { parseRepos } from "./pages/NewTask";
import type { Activity, TaskView } from "./api/types";
import { columns } from "./pages/Tasks";
import { Conversation } from "./pages/Task";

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

function task(over: Partial<TaskView>): TaskView {
  return {
    id: "t1",
    factory: "dev",
    target: {},
    prompt: "Fix the bug",
    state: "INPROGRESS",
    createdAt: new Date().toISOString(),
    runs: [{ id: "r1", task: "t1", worker: "foreman", state: "INPROGRESS", createdAt: new Date().toISOString() }],
    ...over,
  };
}

describe("tasks board", () => {
  it("puts tasks in queued, stage, foreman and ended-today columns", () => {
    const now = new Date().toISOString();
    const cols = columns([
      task({ id: "a", state: "QUEUED" }),
      task({ id: "b", stage: "review", stageDisplay: "Review" }),
      task({ id: "c", stage: "triage" }),
      task({ id: "d" }),
      task({ id: "e", state: "SUCCEEDED", finishedAt: now }),
      task({ id: "f", state: "FAILED", finishedAt: "2020-01-01T00:00:00Z" }),
    ]);
    expect(cols.map((c) => [c.name, c.tasks.map((t) => t.id).join("")])).toEqual([
      ["Queued", "a"],
      ["triage", "c"],
      ["Review", "b"],
      ["With the foreman", "d"],
      ["Ended today", "e"],
    ]);
  });
});

describe("task conversation", () => {
  it("shows the prompt, agent messages, folded tool calls and the result", () => {
    const base = { schema: 1, time: new Date().toISOString(), factory: "dev", task: "t1", run: "r1" };
    const items = [
      { ...base, seq: 1, kind: "message", text: "Looking at it" },
      { ...base, seq: 2, kind: "tool_call", id: "x", name: "Bash", input: {} },
      { ...base, seq: 3, kind: "tool_result", id: "x", output: "ok" },
      { ...base, seq: 4, kind: "result", is_error: false, text: "Fixed it", cost_usd: 0.5 },
    ] as Activity[];
    render(<Conversation task={task({})} items={items} />);
    expect(screen.getByText("Fix the bug")).toBeTruthy();
    expect(screen.getByText("Looking at it")).toBeTruthy();
    expect(screen.getByText("Worked · 1 tool call")).toBeTruthy();
    expect(screen.getByText("Fixed it")).toBeTruthy();
    expect(screen.getByText(/foreman finished · \$0.50/)).toBeTruthy();
  });
});
