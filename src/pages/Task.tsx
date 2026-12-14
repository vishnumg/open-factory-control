// One task as a conversation: your prompt, what the agents say, stages as
// cards, questions answered in place, tool calls folded away. Facts, runs and
// Cancel sit in the side panel.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { useClient } from "../connection";
import { isFinal, type Activity, type QuestionView, type RunView, type TaskView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import { ActivityItem } from "../components/Transcript";
import { Ago, ErrorText, StateBadge, cost, money, shortId, startedBy, targetText, title, waitingOnYou } from "../components/bits";

/** Kinds after which the task row has changed. */
const CHANGES = new Set(["run_state", "stage_started", "stage_finished", "gate_opened", "decision_asked", "answered", "result"]);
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

function Worked({ items }: { items: Activity[] }) {
  const calls = items.filter((a) => a.kind === "tool_call").length;
  const failed = items.some((a) => (a.kind === "tool_result" && a.is_error) || (a.kind === "setup_command" && a.exit_code !== 0));
  const label = calls ? `Worked · ${calls} tool ${calls === 1 ? "call" : "calls"}` : "Set up";
  return (
    <details className="worked">
      <summary>
        {label}
        {failed && " · some failed"}
      </summary>
      <div className="inner">
        {items.map((a) => (
          <ActivityItem key={a.seq} a={a} />
        ))}
      </div>
    </details>
  );
}

function Agent({ who, children }: { who: string; children: ReactNode }) {
  return (
    <div className="bubble-agent">
      <span className="avatar" aria-hidden>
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
  const questions = new Map<string, QuestionView>((task.questions ?? []).map((q) => [q.id, q]));
  const out: ReactNode[] = [
    <div key="prompt" className="bubble-you">
      <div className="who">{startedBy(task)}</div>
      <div className="text">{task.prompt}</div>
    </div>,
  ];
  let work: Activity[] = [];
  const flushWork = () => {
    if (work.length) out.push(<Worked key={`w${work[0].seq}`} items={work} />);
    work = [];
  };
  for (const a of items) {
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
            {a.text}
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
              <span className="kind">{a.kind === "gate_opened" ? `Gate ${a.gate}` : "Decision"}</span>
              <span>{a.prompt}</span>
            </div>,
          );
        break;
      }
      case "answered":
        out.push(
          <div key={a.seq} className="bubble-you">
            <div className="who">{a.by ?? "Answer"}</div>
            <div className="text">{a.answer}</div>
          </div>,
        );
        break;
      case "run_state":
        if (a.state === "QUEUED" || a.state === "INPROGRESS") break;
        out.push(
          <div key={a.seq} className={a.state === "FAILED" || a.state === "ERROR" ? "meta-line bad" : "meta-line"}>
            {a.worker} {a.state.toLowerCase()}
            {a.reason && `: ${a.reason}`}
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
        out.push(
          <div key={a.seq} className={a.is_error ? "result-card is-error" : "result-card"}>
            <div className="label">
              {who} finished
              {a.cost_usd !== undefined && ` · $${a.cost_usd.toFixed(2)}`}
              {a.turns !== undefined && ` · ${a.turns} turns`}
              {a.duration_ms !== undefined && ` · ${Math.round(a.duration_ms / 1000)}s`}
            </div>
            {a.text && <div className="message">{a.text}</div>}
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

/** Stages in the order the task reached them, and where it is now. */
function StageStrip({ task, items }: { task: TaskView; items: Activity[] }) {
  const seen: string[] = [];
  const finished = new Set<string>();
  for (const a of items) {
    if (a.kind === "stage_started" && !seen.includes(a.stage)) seen.push(a.stage);
    if (a.kind === "stage_finished") finished.add(a.stage);
  }
  if (!seen.length) return null;
  const now = isFinal(task.state) ? undefined : task.stage;
  return (
    <ol className="stages" aria-label="Stages">
      {seen.flatMap((s, i) => [
        i > 0 ? (
          <li key={`a${s}`} className="arrow" aria-hidden>
            →
          </li>
        ) : null,
        <li
          key={s}
          className={`st${s === now ? (waitingOnYou(task) ? " wait" : " now") : finished.has(s) ? " done" : ""}`}
        >
          {s === now && task.stageDisplay ? task.stageDisplay : s}
        </li>,
      ])}
    </ol>
  );
}

function Side({ task, run, setRun, items }: { task: TaskView; run: string | null; setRun: (r: string | null) => void; items: Activity[] }) {
  const client = useClient();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const cancel = useMutation({
    mutationFn: () => client.cancel(task.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  const { tokensIn, tokensOut, model } = useMemo(() => {
    let tokensIn = 0;
    let tokensOut = 0;
    let model: string | undefined;
    for (const a of items) {
      if (a.kind === "result") {
        tokensIn += a.input_tokens ?? 0;
        tokensOut += a.output_tokens ?? 0;
      }
      if (a.kind === "harness_started" && !model) model = a.model ?? a.harness;
    }
    return { tokensIn, tokensOut, model };
  }, [items]);

  return (
    <aside className="task-side">
      <div className="stack">
        <div className="row">
          <StateBadge state={task.state} />
          {waitingOnYou(task) && <span className="badge amber">waiting on you</span>}
        </div>
        {!isFinal(task.state) &&
          (confirming ? (
            <div className="row">
              <button type="button" className="danger small" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                Yes, cancel
              </button>
              <button type="button" className="secondary small" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <div>
              <button type="button" className="secondary small" onClick={() => setConfirming(true)}>
                Cancel task
              </button>
            </div>
          ))}
        <ErrorText error={cancel.error} />
      </div>
      <dl className="kv">
        <dt>Factory</dt>
        <dd>
          <Link to={`/factories/${encodeURIComponent(task.factory)}`}>{task.factory}</Link>
        </dd>
        <dt>Target</dt>
        <dd>{targetText(task.target)}</dd>
        <dt>Started by</dt>
        <dd>
          {startedBy(task)}
          {task.trigger?.firedBy && ` (fired by ${task.trigger.firedBy})`}
        </dd>
        <dt>Started</dt>
        <dd>
          <Ago time={task.createdAt} />
        </dd>
        {task.finishedAt && (
          <>
            <dt>Ended</dt>
            <dd>
              <Ago time={task.finishedAt} />
            </dd>
          </>
        )}
        {cost(task) !== undefined && (
          <>
            <dt>Cost</dt>
            <dd>{money(cost(task))}</dd>
          </>
        )}
        {(tokensIn > 0 || tokensOut > 0) && (
          <>
            <dt>Tokens</dt>
            <dd>
              {tokensIn.toLocaleString()} in · {tokensOut.toLocaleString()} out
            </dd>
          </>
        )}
        {model && (
          <>
            <dt>Model</dt>
            <dd>{model}</dd>
          </>
        )}
        <dt>Id</dt>
        <dd>
          <code>{shortId(task.id)}</code>
        </dd>
      </dl>
      <div className="stack">
        <h3 className="section-title">Runs</h3>
        <ul className="runs">
          <li>
            <button type="button" className={run === null ? "run active" : "run"} onClick={() => setRun(null)}>
              All runs
            </button>
          </li>
          {ordered(task.runs).map(({ run: r, depth }) => (
            <li key={r.id} style={{ paddingLeft: `${depth}rem` }}>
              <button type="button" className={run === r.id ? "run active" : "run"} onClick={() => setRun(r.id)}>
                {r.worker} <StateBadge state={r.state} />
                {r.stage && <span className="muted"> {r.stage}</span>}
                {r.costUsd !== undefined && <span className="muted"> {money(r.costUsd)}</span>}
              </button>
              {r.reason && <div className="reason">{r.reason}</div>}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

export function Task() {
  const { id = "" } = useParams();
  const client = useClient();
  const task = useQuery({ queryKey: ["tasks", "one", id], queryFn: () => client.task(id) });
  const { items, error: streamError } = useActivity(id);
  const [run, setRun] = useState<string | null>(null);

  if (task.error)
    return (
      <div className="page">
        <ErrorText error={task.error} />
      </div>
    );
  const t = task.data;
  if (!t) return <p className="page muted">Loading…</p>;
  const shown = run ? items.filter((a) => a.run === run || (!a.run && run === t.runs[0]?.id)) : items;

  return (
    <div className="task-layout">
      <div className="task-main">
        <header className="task-head">
          <div className="crumb">
            <Link to="/tasks">Tasks</Link> · {t.factory}
          </div>
          <h1>{title(t, 120)}</h1>
          <StageStrip task={t} items={items} />
        </header>
        <ErrorText error={streamError} />
        <Conversation task={t} items={shown} />
      </div>
      <Side task={t} run={run} setRun={setRun} items={items} />
    </div>
  );
}
