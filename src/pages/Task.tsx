// One task: its state, questions, runs and live transcript.

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useClient } from "../connection";
import { isFinal, type Activity, type RunView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import { Transcript } from "../components/Transcript";
import { Ago, ErrorText, StateBadge, cost, firstLine, money, shortId, targetText } from "../components/bits";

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

/** Stages in the order the task reached them. */
export function stagesReached(runs: RunView[]): string[] {
  const out: string[] = [];
  const byTime = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const r of byTime) if (r.stage && !out.includes(r.stage)) out.push(r.stage);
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
  const shown = run ? items.filter((a) => a.run === run || (!a.run && run === t.runs[0]?.id)) : items;
  const stages = stagesReached(t.runs);
  const session = [...items].reverse().find((a) => a.kind === "harness_started");
  const sandbox = [...items].reverse().find((a) => a.kind === "sandbox_ready");

  return (
    <div className="page wide">
      <div className="task-layout">
        <div className="task-main">
          <h1 style={{ margin: "0 0 6px", fontSize: 22 }}>{firstLine(t.prompt, 90)}</h1>
          <p className="muted" style={{ margin: "0 0 8px" }}>
            <StateBadge state={t.state} /> {t.factory} · {targetText(t.target)} · <code>{shortId(t.id)}</code>
          </p>
          {stages.length > 0 && (
            <div className="stages" aria-label="Stages">
              {stages.map((s, i) => (
                <span key={s} className={s === t.stage ? "on" : "muted"}>
                  {i > 0 && <span aria-hidden="true">→ </span>}
                  {s}
                </span>
              ))}
            </div>
          )}
          <pre className="task-prompt">{t.prompt}</pre>

          <h2 className="k">Conversation</h2>
          <ErrorText error={streamError} />
          <Transcript items={shown} />

          {open.length > 0 ? (
            <section aria-label="Waiting on you">
              <h2 className="k need">Waiting on you</h2>
              {open.map((q) => (
                <QuestionCard key={q.id} question={q} task={t.id} />
              ))}
            </section>
          ) : (
            <div className="composer">
              <label htmlFor="reply" className="hint">
                Reply to the foreman
              </label>
              <textarea id="reply" rows={3} disabled placeholder="Write to the foreman…" />
              <span className="hint">
                ofrd can't take a message for a task yet, only answers to its gates and decisions. This box starts
                working once ofrd has a route to continue a task's conversation.
              </span>
            </div>
          )}
        </div>

        <aside className="task-side">
          <section className="panel">
            <h2>Status</h2>
            <dl className="facts" style={{ margin: 0 }}>
              <dt>State</dt>
              <dd>
                <StateBadge state={t.state} />
              </dd>
              {(t.stageDisplay || t.stage) && (
                <>
                  <dt>Stage</dt>
                  <dd>{t.stageDisplay ?? t.stage}</dd>
                </>
              )}
              <dt>Started</dt>
              <dd>
                <Ago time={t.createdAt} />
              </dd>
              {t.trigger && (
                <>
                  <dt>By</dt>
                  <dd>
                    {t.trigger.automation}
                    {t.trigger.event ? ` (${t.trigger.provider} ${t.trigger.event})` : ""}
                  </dd>
                </>
              )}
              {cost(t) !== undefined && (
                <>
                  <dt>Cost</dt>
                  <dd>{money(cost(t))}</dd>
                </>
              )}
            </dl>
            {!isFinal(t.state) && (
              <div className="actions" style={{ marginBottom: 0 }}>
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
                <li key={r.id} style={{ paddingLeft: `${depth * 1}rem` }}>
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

          {(session || sandbox) && (
            <section className="panel">
              <h2>Session</h2>
              <dl className="facts" style={{ margin: 0 }}>
                {session?.kind === "harness_started" && (
                  <>
                    <dt>Harness</dt>
                    <dd>
                      {session.harness}
                      {session.model ? ` · ${session.model}` : ""}
                    </dd>
                    {session.session && (
                      <>
                        <dt>Session</dt>
                        <dd>
                          <code>{session.session.slice(0, 13)}</code>
                        </dd>
                      </>
                    )}
                  </>
                )}
                {sandbox?.kind === "sandbox_ready" && (
                  <>
                    <dt>Sandbox</dt>
                    <dd>
                      {sandbox.runner} · <code>{sandbox.image}</code>
                    </dd>
                  </>
                )}
              </dl>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
