// Home: what needs you first (gates and decisions, answered in place, then
// failures), then what is running, what just finished, and how ofrd is.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useClient } from "../connection";
import { isFinal, type TaskView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import {
  Ago,
  Empty,
  ErrorText,
  StateBadge,
  cost,
  isToday,
  money,
  openQuestions,
  startedBy,
  title,
  waitingOnYou,
} from "../components/bits";

const POLL = 3000;
const DISMISSED_KEY = "ofr-control.dismissed";

function loadDismissed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function where(t: TaskView): string {
  return [t.factory, t.stageDisplay ?? t.stage ?? (t.target.worker ? `worker ${t.target.worker}` : undefined), startedBy(t)]
    .filter(Boolean)
    .join(" · ");
}

export function Home() {
  const client = useClient();
  const blocked = useQuery({
    queryKey: ["tasks", "blocked"],
    queryFn: () => client.tasks({ states: ["BLOCKED"], limit: 100 }),
    refetchInterval: POLL,
  });
  const failed = useQuery({
    queryKey: ["tasks", "failed"],
    queryFn: () => client.tasks({ states: ["FAILED", "ERROR"], limit: 20 }),
    refetchInterval: POLL,
  });
  const running = useQuery({
    queryKey: ["tasks", "running"],
    queryFn: () => client.tasks({ states: ["QUEUED", "INPROGRESS"], limit: 50 }),
    refetchInterval: POLL,
  });
  const recent = useQuery({
    queryKey: ["tasks", "recent"],
    queryFn: () => client.tasks({ limit: 100 }),
    refetchInterval: 10_000,
  });
  const version = useQuery({ queryKey: ["version"], queryFn: () => client.version() });
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });

  const [dismissed, setDismissed] = useState(loadDismissed);
  const dismiss = (id: string) => {
    const next = new Set(dismissed).add(id);
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next].slice(-200)));
    setDismissed(next);
  };

  const waiting = (blocked.data ?? []).filter(waitingOnYou);
  const failures = (failed.data ?? []).filter((t) => !dismissed.has(t.id));
  const today = (recent.data ?? []).filter((t) => isToday(t.createdAt) || isToday(t.finishedAt));
  const endedToday = today.filter((t) => isFinal(t.state) && isToday(t.finishedAt));
  const spendToday = today.reduce((sum, t) => sum + (cost(t) ?? 0), 0);
  const questions = waiting.flatMap(openQuestions);
  const gates = questions.filter((q) => q.gate).length;
  const finishedRecently = (recent.data ?? []).filter((t) => isFinal(t.state) && t.state !== "FAILED" && t.state !== "ERROR").slice(0, 6);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Home</h1>
          <p>What needs you first, then everything ofrd is doing.</p>
        </div>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="k">Waiting on you</div>
          <div className="v amber">{waiting.length}</div>
          <div className="k">
            {gates} {gates === 1 ? "gate" : "gates"} · {questions.length - gates}{" "}
            {questions.length - gates === 1 ? "decision" : "decisions"}
          </div>
        </div>
        <div className="tile">
          <div className="k">Running</div>
          <div className="v blue">{running.data?.length ?? "–"}</div>
          <div className="k">{running.data?.filter((t) => t.state === "QUEUED").length ?? 0} queued</div>
        </div>
        <div className="tile">
          <div className="k">Finished today</div>
          <div className="v">{endedToday.length}</div>
          <div className="k">
            {endedToday.filter((t) => t.state === "SUCCEEDED").length} succeeded ·{" "}
            {endedToday.filter((t) => t.state !== "SUCCEEDED").length} other
          </div>
        </div>
        <div className="tile">
          <div className="k">Spend today</div>
          <div className="v">{money(spendToday)}</div>
          <div className="k">tasks started or ended today</div>
        </div>
      </div>

      <section className="stack" aria-labelledby="waiting">
        <h2 id="waiting" className="section-title amber">
          Waiting on you
        </h2>
        <ErrorText error={blocked.error} />
        {blocked.isSuccess && waiting.length === 0 && <Empty>Nothing waits on you.</Empty>}
        {waiting.map((t) => (
          <section key={t.id} className="card">
            <div className="card-meta">{where(t)}</div>
            <Link to={`/tasks/${t.id}`} className="card-title">
              {title(t)}
            </Link>
            {openQuestions(t).map((q) => (
              <QuestionCard key={q.id} question={q} task={t.id} />
            ))}
          </section>
        ))}
      </section>

      {(running.data?.length ?? 0) > 0 && (
        <section className="stack" aria-labelledby="running">
          <h2 id="running" className="section-title">
            Running now
          </h2>
          <div className="grid2">
            {running.data!.map((t) => (
              <Link key={t.id} to={`/tasks/${t.id}`} className="card">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <b>{title(t, 60)}</b>
                  <span className="muted small">
                    <Ago time={t.createdAt} />
                  </span>
                </div>
                <div className="muted small">{where(t)}</div>
                <StateBadge state={t.state} />
              </Link>
            ))}
          </div>
        </section>
      )}
      <ErrorText error={running.error} />

      {failures.length > 0 && (
        <section className="stack" aria-labelledby="failed">
          <h2 id="failed" className="section-title">
            Failed
          </h2>
          {failures.map((t) => {
            const reason = t.runs.find((r) => r.reason)?.reason;
            return (
              <section key={t.id} className="card failed">
                <div className="row">
                  <StateBadge state={t.state} />
                  <Link to={`/tasks/${t.id}`} className="card-title">
                    {title(t)}
                  </Link>
                </div>
                <div className="muted small">
                  {where(t)} · <Ago time={t.finishedAt ?? t.createdAt} /> {money(cost(t)) && `· ${money(cost(t))}`}
                </div>
                {reason && <p className="reason">{reason}</p>}
                <div>
                  <button type="button" className="secondary small" onClick={() => dismiss(t.id)}>
                    Dismiss
                  </button>
                </div>
              </section>
            );
          })}
        </section>
      )}
      <ErrorText error={failed.error} />

      {finishedRecently.length > 0 && (
        <section className="stack" aria-labelledby="recent">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 id="recent" className="section-title">
              Recent results
            </h2>
            <Link to="/tasks?show=complete" className="text-link small">
              All tasks
            </Link>
          </div>
          <div className="card flush">
            <table>
              <tbody>
                {finishedRecently.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <StateBadge state={t.state} />
                    </td>
                    <td>
                      <Link to={`/tasks/${t.id}`}>{title(t, 70)}</Link>
                    </td>
                    <td className="muted">{startedBy(t)}</td>
                    <td className="num">{money(cost(t))}</td>
                    <td className="num muted">
                      <Ago time={t.finishedAt ?? t.createdAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card strip" aria-label="System">
        <b>System</b>
        {version.data ? (
          <span>
            ofrd {version.data.version} · API {version.data.api} · spec {version.data.specVersion}
          </span>
        ) : (
          <span className="bad">ofrd not answering</span>
        )}
        <Link to="/factories">
          {factories.data?.length ?? 0} {factories.data?.length === 1 ? "factory" : "factories"}
        </Link>
      </section>
    </div>
  );
}
