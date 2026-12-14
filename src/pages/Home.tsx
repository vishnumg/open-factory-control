// What needs you: open gates and decisions, then failures you have not
// dismissed, then what is running.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClient } from "../connection";
import type { TaskView } from "../api/types";
import { QuestionCard } from "../components/AnswerForm";
import { Ago, Empty, ErrorText, StateBadge, TaskLink, firstLine, targetText } from "../components/bits";

const POLL = 3000;
const DISMISSED_KEY = "ofr-control.dismissed";

function loadDismissed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

function TaskSummary({ t }: { t: TaskView }) {
  return (
    <div className="task-summary">
      <TaskLink id={t.id} /> <StateBadge state={t.state} /> <span className="muted">{t.factory}</span>{" "}
      <span className="muted">{targetText(t.target)}</span>
      {t.stageDisplay || t.stage ? <span className="muted"> at {t.stageDisplay ?? t.stage}</span> : null}{" "}
      <Ago time={t.createdAt} />
      <div className="prompt-line">{firstLine(t.prompt)}</div>
    </div>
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

  const waiting = (blocked.data ?? []).filter((t) => t.questions?.some((q) => q.answer === undefined));
  const failures = (failed.data ?? []).filter((t) => !dismissed.has(t.id));

  return (
    <div className="page">
      <h1>Waiting on you</h1>
      <ErrorText error={blocked.error} />
      {blocked.isSuccess && waiting.length === 0 && <Empty>No gates or decisions are waiting.</Empty>}
      {waiting.map((t) => (
        <section key={t.id} className="card">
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
          <h2>Failed</h2>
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

      <h2>Running</h2>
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
