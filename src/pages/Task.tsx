// One task as a conversation: your prompt, what the agents say, stages as
// cards, questions answered in place, tool calls folded away. Status, runs
// and the session sit in the side panel.

import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { useAnswerer, useClient } from "../connection";
import { isFinal, type Activity, type QuestionView, type RunView, type TaskView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import { unitText, verdict } from "../evaluation";
import { Markdown } from "../components/Markdown";
import { ActivityItem, ToolStep, endedBy } from "../components/Transcript";
import { agentOf, settle, subagents, working, type Subagent } from "../subagents";
import {
  Ago,
  ErrorText,
  StateBadge,
  cost,
  firstLine,
  isConversation,
  kindOf,
  money,
  openQuestions,
  openReply,
  shortId,
  startedBy,
  targetText,
  title,
} from "../components/bits";

/** Kinds after which the task row has changed. */
const CHANGES = new Set([
  "run_state",
  "stage_started",
  "stage_finished",
  "gate_opened",
  "decision_asked",
  "answered",
  "result",
  "your_turn",
  "user_message",
  "conversation_ended",
]);
/** Kinds folded into "Worked" groups. */
const WORK = new Set(["tool_call", "tool_result", "setup_command", "sandbox_ready", "repo_checked_out", "harness_started"]);

function useActivity(task: string) {
  const client = useClient();
  const qc = useQueryClient();
  const [items, setItems] = useState<Activity[]>([]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setItems([]);
    const abort = new AbortController();
    let pending: Activity[] = [];
    let frame = 0;
    // Batch a replay of many items into few renders.
    const flush = () => {
      frame = 0;
      const batch = pending;
      pending = [];
      setItems((prev) => [...prev, ...batch]);
    };
    client.followActivity(
      { task },
      (a) => {
        setError(null);
        pending.push(a);
        if (!frame) frame = window.setTimeout(flush, 50);
        if (CHANGES.has(a.kind)) qc.invalidateQueries({ queryKey: ["tasks"] });
      },
      abort.signal,
      setError,
    );
    return () => {
      abort.abort();
      if (frame) clearTimeout(frame);
    };
  }, [client, qc, task]);
  return { items, error };
}

/** Runs as a tree: each run, then the runs it started. */
function ordered(runs: RunView[]): { run: RunView; depth: number }[] {
  const out: { run: RunView; depth: number }[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const r of runs.filter((r) => r.parent === parent)) {
      out.push({ run: r, depth });
      walk(r.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** Stages in the order the task reached them. */
export function stagesReached(runs: RunView[]): string[] {
  const out: string[] = [];
  const byTime = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const r of byTime) if (r.stage && !out.includes(r.stage)) out.push(r.stage);
  return out;
}

/** A work group's rows: each tool call paired with its result. */
export function workRows(items: Activity[]): ReactNode[] {
  const results = new Map<string, Extract<Activity, { kind: "tool_result" }>>();
  for (const a of items) if (a.kind === "tool_result" && a.id) results.set(a.id, a);
  const paired = new Set<string>();
  const out: ReactNode[] = [];
  for (const a of items) {
    if (a.kind === "tool_call") {
      const r = a.id ? results.get(a.id) : undefined;
      if (r) paired.add(a.id);
      out.push(<ToolStep key={a.seq} name={a.name} input={a.input} output={r?.output} isError={r?.is_error} />);
    } else if (a.kind === "tool_result") {
      // A result whose call is in this group is already shown with it; a lone empty one says nothing.
      if ((a.id && paired.has(a.id)) || !a.output.trim()) continue;
      out.push(<ActivityItem key={a.seq} a={a} />);
    } else out.push(<ActivityItem key={a.seq} a={a} />);
  }
  return out;
}

function Worked({ items }: { items: Activity[] }) {
  const [open, setOpen] = useState(false);
  const calls = items.filter((a) => a.kind === "tool_call").length;
  const failed = items.some((a) => (a.kind === "tool_result" && a.is_error) || (a.kind === "setup_command" && a.exit_code !== 0));
  return (
    <details className="worked" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        {calls ? `Worked · ${calls} tool ${calls === 1 ? "call" : "calls"}` : "Set up the sandbox"}
        {failed && " · some failed"}
      </summary>
      {/* Only rendered when open, so a closed group copies as its summary line alone. */}
      {open && <div className="inner">{workRows(items)}</div>}
    </details>
  );
}

const STATUS_TEXT: Record<Subagent["status"], string> = {
  running: "Working",
  completed: "Done",
  failed: "Failed",
  stopped: "Stopped",
};
const STATUS_CLASS: Record<Subagent["status"], string> = {
  running: "state-inprogress",
  completed: "state-succeeded",
  failed: "state-failed",
  stopped: "state-failed",
};

/** One subagent: what it is for, its state, and, opened, its own work. */
export function SubagentCard({ agent, who }: { agent: Subagent; who: string }) {
  const [open, setOpen] = useState(false);
  const calls = agent.items.filter((a) => a.kind === "tool_call").length;
  return (
    <details className="subagent" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <span className="kind">Subagent of {who}</span>
        <b>{agent.description}</b>
        <span className={`badge ${STATUS_CLASS[agent.status]}`}>{STATUS_TEXT[agent.status]}</span>
        {calls > 0 && (
          <span className="muted">
            {calls} tool {calls === 1 ? "call" : "calls"}
          </span>
        )}
        {agent.activity && <span className="detail">{agent.activity}</span>}
      </summary>
      {open && (
        <div className="inner">{workRows(agent.items)}</div>
      )}
      {!open && agent.summary && <Markdown className="summary" text={agent.summary} />}
    </details>
  );
}

function Agent({ who, children }: { who: string; children: ReactNode }) {
  return (
    <div className="bubble-agent">
      <span className="avatar" aria-hidden="true">
        {who.slice(0, 1).toUpperCase()}
      </span>
      <div>
        <div className="who">{who}</div>
        <div className="text">{children}</div>
      </div>
    </div>
  );
}

/** The conversation, built from the activity stream. */
export function Conversation({ task, items }: { task: TaskView; items: Activity[] }) {
  const workerOf = new Map(task.runs.map((r) => [r.id, r.worker]));
  // A judge's own work shows when its run is picked; its verdict shows as a score line.
  const judges = new Set(task.runs.filter((r) => r.scorer).map((r) => r.id));
  if (judges.size && !items.every((a) => a.run && judges.has(a.run))) items = items.filter((a) => !a.run || !judges.has(a.run));
  const questions = new Map<string, QuestionView>((task.questions ?? []).map((q) => [q.id, q]));
  const out: ReactNode[] = [
    <div key="prompt" className="bubble-you">
      <div className="who">
        {startedBy(task)} · <Ago time={task.createdAt} />
      </div>
      <Markdown className="text" text={task.prompt} human />
    </div>,
  ];
  let work: Activity[] = [];
  const flushWork = () => {
    if (work.length) out.push(<Worked key={`w${work[0].seq}`} items={work} />);
    work = [];
  };
  // Each subagent shows once, as a card where it started; its own work is inside it.
  const agents = new Map(settle(subagents(items), task.runs).map((s) => [s.id, s]));
  const placed = new Set<string>();
  let lastText: string | undefined;
  for (const a of items) {
    const sub = a.kind === "subagent" ? a.id : agentOf(a);
    if (sub) {
      const s = agents.get(sub);
      if (s && !placed.has(sub)) {
        placed.add(sub);
        flushWork();
        out.push(<SubagentCard key={`s${sub}`} agent={s} who={(a.run && workerOf.get(a.run)) || "agent"} />);
      }
      continue;
    }
    if (a.kind === "message") lastText = a.text;
    else if (a.kind !== "result" && !WORK.has(a.kind)) lastText = undefined;
    if (WORK.has(a.kind)) {
      work.push(a);
      continue;
    }
    flushWork();
    const who = (a.run && workerOf.get(a.run)) || "agent";
    switch (a.kind) {
      case "task_submitted":
        break;
      case "message":
        out.push(
          <Agent key={a.seq} who={who}>
            <Markdown text={a.text} />
          </Agent>,
        );
        break;
      case "stage_started":
        out.push(
          <div key={a.seq} className="stage-card">
            <span className="kind">Stage</span>
            <b>{a.stage}</b>
            <span className="muted">
              {a.worker} · {a.execution}
            </span>
            {a.inputs && <span className="detail">{a.inputs}</span>}
          </div>,
        );
        break;
      case "stage_finished":
        out.push(
          <div key={a.seq} className="stage-card">
            <span className="kind">Finished</span>
            <b>{a.stage}</b>
            <span className="muted">→ {a.to}</span>
            {a.outputs && <span className="detail">{a.outputs}</span>}
          </div>,
        );
        break;
      case "gate_opened":
      case "decision_asked": {
        const q = questions.get(a.question);
        if (q && q.answer === undefined) out.push(<QuestionCard key={a.seq} question={q} task={task.id} />);
        else
          out.push(
            <div key={a.seq} className="stage-card">
              <span className="kind">{a.kind === "gate_opened" ? `Gate · ${a.stage} → ${a.gate}` : `Decision · ${a.stage}`}</span>
              <Markdown className="detail" text={a.prompt} />
            </div>,
          );
        break;
      }
      case "your_turn":
        // The foreman's message is already above; the composer takes your turn.
        break;
      case "user_message":
        out.push(
          <div key={a.seq} className="bubble-you">
            <div className="who">
              {a.by ?? "You"} · <Ago time={a.time} />
              {a.queued && " · for the foreman's next turn"}
            </div>
            <Markdown className="text" text={a.text} human />
          </div>,
        );
        break;
      case "conversation_ended":
        out.push(
          <div key={a.seq} className="result-card">
            <div className="label">{endedBy(a.by)}</div>
            {a.summary && <Markdown className="message" text={a.summary} />}
          </div>,
        );
        break;
      case "answered":
        out.push(
          <div key={a.seq} className="bubble-you">
            <div className="who">{a.by ?? "Answer"}</div>
            <Markdown className="text" text={a.answer} human />
          </div>,
        );
        break;
      case "run_state":
        // BLOCKED shows as the question card or the composer instead.
        if (a.state === "QUEUED" || a.state === "INPROGRESS" || a.state === "BLOCKED") break;
        out.push(
          <div key={a.seq} className={a.state === "FAILED" || a.state === "ERROR" ? "meta-line bad" : "meta-line"}>
            {a.worker} {a.state.toLowerCase()}
            {a.reason && `: ${a.reason}`}
          </div>,
        );
        break;
      case "score_recorded":
        out.push(
          <div key={a.seq} className="score-line">
            <span>
              {a.scorer} on {unitText(a, task.runs)}:
            </span>
            <span className={`badge ${a.passed ? "state-succeeded" : "state-failed"}`}>{a.label}</span>
            {a.reasoning && <span>{firstLine(a.reasoning, 120)}</span>}
          </div>,
        );
        break;
      case "scoring_failed":
        out.push(
          <div key={a.seq} className="meta-line">
            {a.scorer} could not judge {unitText(a, task.runs)}: {a.error}
          </div>,
        );
        break;
      case "egress_blocked":
        out.push(
          <div key={a.seq} className="meta-line bad">
            egress blocked: {a.host} is not in the run's networkPolicy
          </div>,
        );
        break;
      case "notice":
        out.push(
          <div key={a.seq} className="meta-line">
            {a.message}
          </div>,
        );
        break;
      case "result":
        // A turn whose result is the message just shown needs only its numbers.
        if (!a.is_error && a.text && a.text === lastText) {
          out.push(
            <div key={a.seq} className="meta-line">
              {who} finished {a.unprompted ? "a turn it took by itself, after background work ended" : "its turn"}
              {a.cost_usd !== undefined && ` · ${money(a.cost_usd)}`}
              {a.duration_ms !== undefined && ` · ${Math.round(a.duration_ms / 1000)}s`}
            </div>,
          );
          break;
        }
        out.push(
          <div key={a.seq} className={a.is_error ? "result-card is-error" : "result-card"}>
            <div className="label">
              {who} finished
              {a.cost_usd !== undefined && ` · $${a.cost_usd.toFixed(2)}`}
              {a.turns !== undefined && ` · ${a.turns} turns`}
              {a.duration_ms !== undefined && ` · ${Math.round(a.duration_ms / 1000)}s`}
            </div>
            {a.text && <Markdown className="message" text={a.text} />}
          </div>,
        );
        break;
      default:
        out.push(<ActivityItem key={a.seq} a={a} />);
    }
  }
  flushWork();
  return <div className="convo">{out}</div>;
}

function StageStrip({ task, items }: { task: TaskView; items: Activity[] }) {
  const stages = stagesReached(task.runs);
  if (!stages.length) return null;
  const now = isFinal(task.state) ? undefined : task.stage;
  const q = openQuestions(task)[0];
  const done = new Set(items.flatMap((a) => (a.kind === "stage_finished" ? [a.stage] : [])));
  return (
    <ol className="stages" aria-label="Stages" style={{ listStyle: "none", padding: 0 }}>
      {stages.flatMap((s, i) => [
        i > 0 ? (
          <li key={`a-${s}`} className="arrow" aria-hidden="true">
            →
          </li>
        ) : null,
        <li key={s} className={`st${s === now ? (q ? " wait" : " now") : done.has(s) ? " done" : ""}`}>
          {s}
          {s === now && q?.gate && ` · ${q.gate} gate`}
          {s !== now && done.has(s) && " ✓"}
        </li>,
      ])}
    </ol>
  );
}

/** Your next message to the foreman: sent now on your turn, else queued for its next turn. */
function Composer({ task, busy }: { task: TaskView; busy: number }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const reply = openReply(task);
  const asking = openQuestions(task).some((q) => kindOf(q) !== "reply");
  const send = useMutation({
    mutationFn: (t: string) => client.sendMessage(task.id, { text: t, by }),
    onSuccess: () => {
      setText("");
      return qc.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
  const submit = () => {
    if (text.trim() && !asking) send.mutate(text.trim());
  };
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor="reply" className="hint">
        Message the foreman
      </label>
      <textarea
        id="reply"
        rows={3}
        value={text}
        disabled={asking}
        placeholder="Ask how it's going, push back, or give the next instruction…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="hint">
          {asking
            ? "Answer the question above first."
            : reply
              ? busy
                ? `${busy} ${busy === 1 ? "subagent is" : "subagents are"} still working; the foreman writes again when ${busy === 1 ? "it finishes" : "they finish"}. You can write now.`
                : "Enter to send · Shift+Enter for a new line · keeps the whole conversation"
              : "The foreman is working: your message waits for its turn to end."}
        </span>
        <button type="submit" disabled={asking || send.isPending || !text.trim()}>
          {reply ? "Send" : "Queue message"}
        </button>
      </div>
      <ErrorText error={send.error} />
    </form>
  );
}

export function Task() {
  const { id = "" } = useParams();
  const client = useClient();
  const qc = useQueryClient();
  const task = useQuery({ queryKey: ["tasks", "one", id], queryFn: () => client.task(id) });
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const by = useAnswerer();
  const end = useMutation({
    mutationFn: () => client.endTask(id, by),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  const { items, error: streamError } = useActivity(id);
  const [run, setRun] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const cancel = useMutation({
    mutationFn: () => client.cancel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });

  if (task.error) return <ErrorText error={task.error} />;
  const t = task.data;
  if (!t) return <p className="muted">Loading…</p>;
  const waiting = openQuestions(t).length > 0;
  const reply = openReply(t);
  const conversation = isConversation(t, factories.data?.find((f) => f.name === t.factory)?.foreman);
  const shown = run ? items.filter((a) => a.run === run || (!a.run && run === t.runs[0]?.id)) : items;
  // The session is the work's: judges' runs have their own model and sandbox.
  const judges = new Set(t.runs.filter((r) => r.scorer).map((r) => r.id));
  const last = <K extends Activity["kind"]>(kind: K) =>
    [...items].reverse().find((a) => a.kind === kind && !(a.run && judges.has(a.run))) as
      | Extract<Activity, { kind: K }>
      | undefined;
  const session = last("harness_started");
  const sandbox = last("sandbox_ready");
  const workspace = last("repo_checked_out");
  const agents = settle(subagents(items), t.runs);
  const busy = working(agents);
  const tokens = items.reduce(
    (n, a) => (a.kind === "result" ? [n[0] + (a.input_tokens ?? 0), n[1] + (a.output_tokens ?? 0)] : n),
    [0, 0],
  );

  return (
    <div className="page wide">
      <div className="task-layout">
        <div className="task-main">
          <div className="hint">
            <Link to="/tasks">Tasks</Link> · {t.factory} · {targetText(t.target)} · started <Ago time={t.createdAt} /> by{" "}
            {startedBy(t)}
          </div>
          <h1 style={{ margin: "4px 0 8px", fontSize: 22 }}>{title(t, 120)}</h1>
          <StageStrip task={t} items={items} />

          <ErrorText error={streamError} />
          <Conversation task={t} items={shown} />

          {!isFinal(t.state) && conversation && <Composer task={t} busy={busy.length} />}
        </div>

        <aside className="task-side">
          <section className="panel">
            <h2>Status</h2>
            <p style={{ margin: "0 0 8px" }}>
              {waiting ? (
                <span className="badge state-blocked">{reply ? "Your turn" : "Waiting on you"}</span>
              ) : (
                <StateBadge state={t.state} />
              )}
              {!isFinal(t.state) && busy.length > 0 && (
                <span className="badge state-inprogress" style={{ marginLeft: 6 }}>
                  {busy.length} {busy.length === 1 ? "subagent" : "subagents"} working
                </span>
              )}
              {(t.stageDisplay || t.stage) && <span className="muted"> at {t.stageDisplay ?? t.stage}</span>}
            </p>
            <dl className="facts" style={{ margin: 0 }}>
              {t.finishedAt && (
                <>
                  <dt>Ended</dt>
                  <dd>
                    <Ago time={t.finishedAt} />
                  </dd>
                </>
              )}
              {t.trigger && (
                <>
                  <dt>Automation</dt>
                  <dd>
                    {t.trigger.automation}
                    {t.trigger.event ? ` (${t.trigger.provider} ${t.trigger.event})` : ""}
                  </dd>
                </>
              )}
              {t.trial && (
                <>
                  <dt>Benchmark</dt>
                  <dd>
                    <Link to={`/evaluation/benchmarks/${t.trial.benchmarkRun}`}>{t.trial.suite}</Link>
                    <span className="muted">
                      {" "}
                      · {t.trial.task} × {t.trial.configuration}
                    </span>
                  </dd>
                </>
              )}
              <dt>Id</dt>
              <dd>
                <code>{shortId(t.id)}</code>
              </dd>
            </dl>
            {reply && (
              <p className="hint" style={{ margin: "0 0 8px" }}>
                The foreman's sandbox sleeps once nobody writes for a while (30 minutes unless ofrd.toml says
                otherwise); your next message wakes it with the same session.
              </p>
            )}
            {!isFinal(t.state) && (
              <div className="actions" style={{ marginBottom: 0 }}>
                {conversation && !confirming && (
                  <button
                    type="button"
                    onClick={() => end.mutate()}
                    disabled={end.isPending || end.isSuccess}
                    title="The task ends as done. If the foreman is working, it ends when its turn does."
                  >
                    {end.isSuccess && !reply ? "Ending…" : "End task"}
                  </button>
                )}
                {confirming ? (
                  <>
                    <button type="button" className="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                      Yes, cancel
                    </button>
                    <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                      Keep it
                    </button>
                  </>
                ) : (
                  <button type="button" className="secondary" onClick={() => setConfirming(true)}>
                    Cancel task
                  </button>
                )}
              </div>
            )}
            <ErrorText error={cancel.error} />
            <ErrorText error={end.error} />
          </section>

          <section className="panel">
            <h2>Runs</h2>
            <ul className="runs">
              <li>
                <button type="button" className={run === null ? "run active" : "run"} onClick={() => setRun(null)}>
                  All runs
                </button>
              </li>
              {ordered(t.runs).map(({ run: r, depth }) => (
                <li key={r.id} style={{ paddingLeft: `${depth}rem` }}>
                  <button type="button" className={run === r.id ? "run active" : "run"} onClick={() => setRun(r.id)}>
                    {r.scorer ? `judge: ${r.scorer}` : r.worker} <StateBadge state={r.state} />
                    {r.stage && <span className="muted"> {r.stage}</span>}
                    {r.costUsd !== undefined && <span className="muted"> {money(r.costUsd)}</span>}
                  </button>
                  {r.reason && <div className="reason">{r.reason}</div>}
                </li>
              ))}
            </ul>
          </section>

          {agents.length > 0 && (
            <section className="panel">
              <h2>Subagents</h2>
              <ul className="runs">
                {agents.map((s) => (
                  <li key={s.id}>
                    <span className={`badge ${STATUS_CLASS[s.status]}`}>{STATUS_TEXT[s.status]}</span> {s.description}
                    {s.run && t.runs.length > 1 && <span className="muted"> · {t.runs.find((r) => r.id === s.run)?.worker}</span>}
                    {s.activity && <div className="reason">{s.activity}</div>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Scores task={t} />

          <section className="panel">
            <h2>Session</h2>
            <dl className="facts" style={{ margin: 0 }}>
              {session && (
                <>
                  <dt>Model</dt>
                  <dd>
                    {session.model ?? session.harness}
                    {session.model && <span className="muted"> · {session.harness}</span>}
                  </dd>
                </>
              )}
              {workspace && (
                <>
                  <dt>Workspace</dt>
                  <dd>{workspace.repo}</dd>
                </>
              )}
              {sandbox && (
                <>
                  <dt>Sandbox</dt>
                  <dd>
                    {sandbox.runner} · <code>{sandbox.image}</code>
                  </dd>
                </>
              )}
              <dt>Cost</dt>
              <dd>{money(cost(t)) || "-"}</dd>
              {(tokens[0] > 0 || tokens[1] > 0) && (
                <>
                  <dt>Tokens</dt>
                  <dd>
                    {tokens[0].toLocaleString()} in · {tokens[1].toLocaleString()} out
                  </dd>
                </>
              )}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** The task's verdicts, and judging it now with every scorer that covers its work. */
function Scores({ task }: { task: TaskView }) {
  const client = useClient();
  const qc = useQueryClient();
  const judging = task.runs.some((r) => r.scorer && !isFinal(r.state));
  const scores = useQuery({
    queryKey: ["scores", "task", task.id, task.runs.length],
    queryFn: () => client.taskScores(task.id),
    refetchInterval: (q) => (judging || q.state.data?.some((s) => s.status === "pending") ? 2000 : false),
  });
  const score = useMutation({
    mutationFn: () => client.score(task.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["scores"] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
  const list = scores.data ?? [];
  const judgedWork = task.runs.some((r) => !r.scorer && isFinal(r.state));
  return (
    <section className="panel">
      <h2>Scores</h2>
      {list.length === 0 ? (
        <p className="muted" style={{ margin: "0 0 8px" }}>
          {score.isSuccess && score.data.length === 0 ? "No scorer covers this task's work." : "Not judged."}
        </p>
      ) : (
        <ul className="scores">
          {list.map((s) => {
            const v = verdict(s);
            return (
              <li key={`${s.scorer}/${JSON.stringify(s.unit)}`}>
                <span className={`badge ${v.cls}`}>{v.text}</span> <b>{s.scorer}</b>{" "}
                <span className="muted">
                  {unitText(s, task.runs)}
                  {s.costUsd !== undefined && ` · ${money(s.costUsd)}`}
                </span>
                {(s.reasoning || s.error) && <div className="reason">{s.reasoning ?? s.error}</div>}
              </li>
            );
          })}
        </ul>
      )}
      {judgedWork && (
        <div className="actions" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className="secondary"
            onClick={() => score.mutate()}
            disabled={score.isPending || judging}
            title="Judge the task with every scorer that covers its work, whatever their sampling rates. A new verdict replaces the earlier one."
          >
            {judging ? "Judging…" : "Score now"}
          </button>
        </div>
      )}
      <ErrorText error={score.error ?? scores.error} />
    </section>
  );
}
