// Home: what needs you first (gates, decisions and the foreman's "your
// turn", answered in place), then
// what is running, what failed, what just finished, and how ofrd is. Each
// thing here has its own home screen; Home links there.

import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useClient } from "../connection";
import { isFinal, type DeliveryView, type TaskView } from "../api/types";
import { QuestionCard, ReplyCard } from "../components/AnswerForm";
import { SetupChecks } from "../components/SetupChecks";
import {
  Ago,
  Empty,
  ErrorText,
  StateBadge,
  cost,
  isToday,
  kindOf,
  money,
  openQuestions,
  questionLabel,
  startedBy,
  title,
  where,
} from "../components/bits";

const POLL = 3000;
const DISMISSED_KEY = "ofr-control.dismissed";
const DAY = 86_400_000;

function loadDismissed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/** Blocked tasks with a question nobody has answered yet. */
export function waitingOnYou(blocked: TaskView[]): TaskView[] {
  return blocked.filter((t) => t.questions?.some((q) => q.answer === undefined));
}

/** What tasks started since local midnight have cost so far. */
export function spentToday(tasks: TaskView[], now = new Date()): number {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return spentSince(tasks, midnight.getTime());
}

export function spentSince(tasks: TaskView[], since: number): number {
  return tasks.filter((t) => Date.parse(t.createdAt) >= since).reduce((sum, t) => sum + (cost(t) ?? 0), 0);
}

/** Deliveries ofrd turned away in the last day. */
export function recentRejections(deliveries: DeliveryView[], now = Date.now()): DeliveryView[] {
  return deliveries.filter((d) => d.outcome === "rejected" && now - Date.parse(d.receivedAt) < DAY);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function meta(t: TaskView): string {
  return [t.factory, where(t), startedBy(t)].join(" · ");
}

function SystemStrip() {
  const client = useClient();
  const version = useQuery({ queryKey: ["version"], queryFn: () => client.version() });
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const deliveries = useQueries({
    queries: (factories.data ?? []).map((f) => ({
      queryKey: ["deliveries", f.name],
      queryFn: () => client.deliveries(f.name, 50),
      refetchInterval: 30_000,
    })),
  });
  const rejected = recentRejections(deliveries.flatMap((d) => d.data ?? []));
  return (
    <section aria-label="System" className="strip">
      <strong>System</strong>
      <Link to="/settings">
        {version.data ? `ofrd ${version.data.version} · API ${version.data.api} · spec ${version.data.specVersion}` : "ofrd not answering"}
      </Link>
      {factories.data && <Link to="/factories">{plural(factories.data.length, "factory", "factories")}</Link>}
      {rejected.length > 0 && (
        <Link to="/automations" className="warn">
          {rejected[0].factory} {rejected[0].source}: {rejected[0].status} {rejected[0].note ?? ""}
          {rejected.length > 1 && ` (+${rejected.length - 1} more today)`}
        </Link>
      )}
    </section>
  );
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
    queryFn: () => client.tasks({ limit: 200 }),
    refetchInterval: 15_000,
  });
  const [dismissed, setDismissed] = useState(loadDismissed);
  const dismiss = (id: string) => {
    const next = new Set(dismissed).add(id);
    // Keep the list from growing forever: failures past the last 20 are not shown anyway.
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next].slice(-200)));
    setDismissed(next);
  };

  const waiting = waitingOnYou(blocked.data ?? []);
  const questions = waiting.flatMap(openQuestions);
  const count = (k: string) => questions.filter((q) => kindOf(q) === k).length;
  const failures = (failed.data ?? []).filter((t) => !dismissed.has(t.id));
  const live = running.data ?? [];
  const queued = live.filter((t) => t.state === "QUEUED").length;
  const all = recent.data ?? [];
  const endedToday = all.filter((t) => isFinal(t.state) && isToday(t.finishedAt));
  const ended = (s: string) => endedToday.filter((t) => t.state === s).length;
  const results = all.filter((t) => t.state === "SUCCEEDED" || t.state === "CANCELLED").slice(0, 6);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Home</h1>
          <p>What needs you first, then everything ofrd is doing.</p>
        </div>
      </div>
      <SetupChecks />

      <div className="tiles">
        <Link to="/tasks?view=list&show=blocked" className="tile">
          <span className="key">Waiting on you</span>
          <span className="val need">{waiting.length}</span>
          <span className="sub">
            {plural(count("gate"), "gate")} · {plural(count("decision"), "decision")} · {plural(count("reply"), "reply", "replies")}
          </span>
        </Link>
        <Link to="/tasks?view=list" className="tile">
          <span className="key">Running</span>
          <span className="val run">{live.length - queued}</span>
          <span className="sub">
            {plural(live.reduce((n, t) => n + t.runs.filter((r) => r.state === "INPROGRESS").length, 0), "run")} ·{" "}
            {queued} queued
          </span>
        </Link>
        <Link to="/tasks?view=list&show=all" className="tile">
          <span className="key">Finished today</span>
          <span className="val">{endedToday.length}</span>
          <span className="sub">
            {ended("SUCCEEDED")} done · {ended("FAILED") + ended("ERROR")} failed · {ended("CANCELLED")} cancelled
          </span>
        </Link>
        <div className="tile">
          <span className="key">Spend today</span>
          <span className="val">{money(spentToday(all))}</span>
          <span className="sub">{money(spentSince(all, Date.now() - 7 * DAY))} in 7 days</span>
        </div>
      </div>

      <h2 className="k need">Waiting on you</h2>
      <ErrorText error={blocked.error} />
      {blocked.isSuccess && waiting.length === 0 && <Empty>Nothing is waiting on you.</Empty>}
      {waiting.map((t) => (
        <section key={t.id} className="card waiting">
          <div className="card-meta">
            <span className="badge state-blocked">{questionLabel(openQuestions(t)[0])}</span> {meta(t)} ·{" "}
            <Ago time={openQuestions(t)[0]?.openedAt ?? t.createdAt} />
          </div>
          <Link to={`/tasks/${t.id}`} className="card-title">
            {title(t)}
          </Link>
          {openQuestions(t).map((q) =>
            kindOf(q) === "reply" ? (
              <ReplyCard key={q.id} question={q} task={t.id} />
            ) : (
              <QuestionCard key={q.id} question={q} task={t.id} />
            ),
          )}
        </section>
      ))}

      {live.length > 0 && (
        <>
          <h2 className="k">Running now</h2>
          <div className="grid2">
            {live.map((t) => (
              <Link key={t.id} to={`/tasks/${t.id}`} className="card">
                <div className="head-row">
                  <span className="card-title">{title(t, 60)}</span>
                  <span className="muted">
                    <Ago time={t.createdAt} />
                  </span>
                </div>
                <span className="card-meta">{meta(t)}</span>
                <span>
                  <StateBadge state={t.state} />
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
      <ErrorText error={running.error} />

      {failures.length > 0 && (
        <>
          <h2 className="k">Failed</h2>
          {failures.map((t) => {
            const reason = t.runs.find((r) => r.reason)?.reason;
            return (
              <section key={t.id} className="card">
                <div className="row">
                  <StateBadge state={t.state} />
                  <Link to={`/tasks/${t.id}`} className="card-title">
                    {title(t)}
                  </Link>
                </div>
                <div className="card-meta">
                  {meta(t)}
                  {reason && <> · {reason}</>} · <Ago time={t.finishedAt ?? t.createdAt} />
                  {cost(t) !== undefined && <> · {money(cost(t))}</>}
                </div>
                <div className="row">
                  <Link to={`/tasks/${t.id}`}>Open</Link>
                  <button type="button" className="secondary" onClick={() => dismiss(t.id)}>
                    Dismiss
                  </button>
                </div>
              </section>
            );
          })}
        </>
      )}
      <ErrorText error={failed.error} />

      {results.length > 0 && (
        <>
          <div className="head-row">
            <h2 className="k">Recent results</h2>
            <Link to="/tasks?view=list&show=complete">All tasks</Link>
          </div>
          <div className="table-box">
            <table>
              <tbody>
                {results.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <StateBadge state={t.state} />
                    </td>
                    <td className="prompt-cell">
                      <Link to={`/tasks/${t.id}`}>{title(t, 70)}</Link>
                    </td>
                    <td className="muted">{startedBy(t)}</td>
                    <td>{money(cost(t))}</td>
                    <td className="muted">
                      <Ago time={t.finishedAt ?? t.createdAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <SystemStrip />
    </div>
  );
}
