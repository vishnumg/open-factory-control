// One task: its state, questions, runs and live transcript.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useClient } from "../connection";
import { isFinal, type Activity, type RunView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import { Transcript } from "../components/Transcript";
import { Ago, ErrorText, StateBadge, cost, money, shortId, targetText } from "../components/bits";

/** Kinds after which the task row has changed. */
const CHANGES = new Set(["run_state", "stage_started", "stage_finished", "gate_opened", "decision_asked", "answered", "result"]);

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

export function Task() {
  const { id = "" } = useParams();
  const client = useClient();
  const qc = useQueryClient();
  const task = useQuery({ queryKey: ["tasks", "one", id], queryFn: () => client.task(id) });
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
  const open = t.questions?.filter((q) => q.answer === undefined) ?? [];
  const answered = t.questions?.filter((q) => q.answer !== undefined) ?? [];
  const shown = run ? items.filter((a) => a.run === run || (!a.run && run === t.runs[0]?.id)) : items;

  return (
    <div className="page">
      <h1>
        Task <code>{shortId(t.id)}</code> <StateBadge state={t.state} />
      </h1>
      <dl className="facts">
        <dt>Factory</dt>
        <dd>{t.factory}</dd>
        <dt>Target</dt>
        <dd>{targetText(t.target)}</dd>
        {(t.stageDisplay || t.stage) && (
          <>
            <dt>Stage</dt>
            <dd>{t.stageDisplay ?? t.stage}</dd>
          </>
        )}
        <dt>Started</dt>
        <dd>
          <Ago time={t.createdAt} />
          {t.trigger && <> by automation {t.trigger.automation}{t.trigger.event ? ` on ${t.trigger.provider} ${t.trigger.event}` : ""}</>}
        </dd>
        {cost(t) !== undefined && (
          <>
            <dt>Cost</dt>
            <dd>{money(cost(t))}</dd>
          </>
        )}
      </dl>
      <pre className="task-prompt">{t.prompt}</pre>
      {!isFinal(t.state) && (
        <div className="actions">
          {confirming ? (
            <>
              <button type="button" className="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
                Yes, cancel the task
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
          <ErrorText error={cancel.error} />
        </div>
      )}

      {open.length > 0 && (
        <section>
          <h2>Waiting on you</h2>
          {open.map((q) => (
            <QuestionCard key={q.id} question={q} task={t.id} />
          ))}
        </section>
      )}

      <section>
        <h2>Runs</h2>
        <ul className="runs">
          <li>
            <button type="button" className={run === null ? "run active" : "run"} onClick={() => setRun(null)}>
              All runs
            </button>
          </li>
          {ordered(t.runs).map(({ run: r, depth }) => (
            <li key={r.id} style={{ paddingLeft: `${depth * 1.25}rem` }}>
              <button type="button" className={run === r.id ? "run active" : "run"} onClick={() => setRun(r.id)}>
                {r.worker} <StateBadge state={r.state} />
                {r.stage && <span className="muted"> {r.stage}</span>}
                {r.costUsd !== undefined && <span className="muted"> {money(r.costUsd)}</span>}
              </button>
              {r.reason && <div className="reason">{r.reason}</div>}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Activity</h2>
        <ErrorText error={streamError} />
        <Transcript items={shown} />
      </section>

      {answered.length > 0 && (
        <section>
          <h2>Answered</h2>
          {answered.map((q) => (
            <QuestionCard key={q.id} question={q} task={t.id} />
          ))}
        </section>
      )}
    </div>
  );
}
