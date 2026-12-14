// The Inbox: what needs you (open gates and decisions), failures you have not
// dismissed, and what is running. A strip at the top links to anything in
// ofrd itself that needs a look; each thing there has its own home screen.

import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useClient } from "../connection";
import type { DeliveryView, TaskView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import { Ago, Empty, ErrorText, StateBadge, TaskLink, cost, firstLine, money, targetText } from "../components/bits";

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
  return tasks
    .filter((t) => Date.parse(t.createdAt) >= midnight.getTime())
    .reduce((sum, t) => sum + (cost(t) ?? 0), 0);
}

/** Deliveries ofrd turned away in the last day. */
export function recentRejections(deliveries: DeliveryView[], now = Date.now()): DeliveryView[] {
  return deliveries.filter((d) => d.outcome === "rejected" && now - Date.parse(d.receivedAt) < DAY);
}

function TaskSummary({ t }: { t: TaskView }) {
  return (
    <div className="task-summary">
      <TaskLink id={t.id}>
        <strong>{firstLine(t.prompt)}</strong>
      </TaskLink>
      <div className="muted" style={{ fontSize: 13 }}>
        <StateBadge state={t.state} /> {t.factory} · {targetText(t.target)}
        {t.stageDisplay || t.stage ? <> · at {t.stageDisplay ?? t.stage}</> : null} · <Ago time={t.createdAt} />
      </div>
    </div>
  );
}

function SystemStrip() {
  const client = useClient();
  const version = useQuery({ queryKey: ["version"], queryFn: () => client.version() });
  const recent = useQuery({
    queryKey: ["tasks", "recent"],
    queryFn: () => client.tasks({ limit: 200 }),
    refetchInterval: 15_000,
  });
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
    <section aria-label="ofrd" className="strip">
      <span>
        {version.data ? `ofrd ${version.data.version} · API ${version.data.api} · spec ${version.data.specVersion}` : "ofrd"}
      </span>
      {recent.data && <Link to="/tasks?view=list&show=all">Spend today {money(spentToday(recent.data))}</Link>}
      {factories.data && <Link to="/factories">{factories.data.length} factories</Link>}
      {rejected.length > 0 && (
        <Link to="/automations" className="warn">
          {rejected.length} webhook {rejected.length === 1 ? "delivery" : "deliveries"} rejected today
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
  const [dismissed, setDismissed] = useState(loadDismissed);
  const dismiss = (id: string) => {
    const next = new Set(dismissed).add(id);
    // Keep the list from growing forever: failures past the last 20 are not shown anyway.
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next].slice(-200)));
    setDismissed(next);
  };

  const waiting = waitingOnYou(blocked.data ?? []);
  const failures = (failed.data ?? []).filter((t) => !dismissed.has(t.id));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Inbox</h1>
          <p>Answer gates and decisions here, or open a task to talk it through.</p>
        </div>
      </div>
      <SystemStrip />

      <h2 className="k need">Waiting on you</h2>
      <ErrorText error={blocked.error} />
      {blocked.isSuccess && waiting.length === 0 && <Empty>Nothing is waiting on you.</Empty>}
      {waiting.map((t) => (
        <section key={t.id} className="card waiting">
          <TaskSummary t={t} />
          {t.questions
            ?.filter((q) => q.answer === undefined)
            .map((q) => (
              <QuestionCard key={q.id} question={q} task={t.id} />
            ))}
        </section>
      ))}

      {failures.length > 0 && (
        <>
          <h2 className="k">Failed</h2>
          {failures.map((t) => {
            const reason = t.runs.find((r) => r.reason)?.reason;
            return (
              <section key={t.id} className="card">
                <TaskSummary t={t} />
                {reason && <p className="reason">{reason}</p>}
                <button type="button" className="secondary" onClick={() => dismiss(t.id)}>
                  Dismiss
                </button>
              </section>
            );
          })}
        </>
      )}
      <ErrorText error={failed.error} />

      <h2 className="k">Running</h2>
      <ErrorText error={running.error} />
      {running.isSuccess && running.data.length === 0 && <Empty>Nothing is running.</Empty>}
      {running.data?.map((t) => (
        <section key={t.id} className="card">
          <TaskSummary t={t} />
        </section>
      ))}
    </div>
  );
}
