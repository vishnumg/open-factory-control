// Small shared pieces: state badges, times, errors, the target's words.

import type { ReactNode } from "react";
import { Link } from "react-router";
import { ApiError } from "../api/client";
import type { QuestionKind, QuestionView, RunState, Target, TaskView } from "../api/types";

export function StateBadge({ state }: { state: RunState }) {
  return <span className={`badge state-${state.toLowerCase()}`}>{state}</span>;
}

export function targetText(t: Target): string {
  if (t.stage) return `stage ${t.stage}`;
  if (t.worker) return `worker ${t.worker}`;
  return "the foreman";
}

export function shortId(id: string): string {
  return id.replace(/-/g, "").slice(0, 12);
}

export function firstLine(s: string, max = 80): string {
  const line = s.split("\n")[0];
  const more = s.includes("\n") || line.length > max;
  return line.slice(0, max) + (more ? "…" : "");
}

/** "3m ago", with the exact time on hover. */
export function Ago({ time, now = Date.now() }: { time: string; now?: number }) {
  return <time dateTime={time} title={new Date(time).toLocaleString()}>{ago(time, now)}</time>;
}

export function ago(time: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(time)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function cost(task: TaskView): number | undefined {
  const costs = task.runs.map((r) => r.costUsd).filter((c): c is number => c !== undefined);
  return costs.length ? costs.reduce((a, b) => a + b, 0) : undefined;
}

/** Dollars to the cent, or to four places below half a cent, so a cheap run does not read as free. */
export function money(usd: number | undefined): string {
  if (usd === undefined) return "";
  return usd > 0 && usd < 0.005 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError ? error.message : String(error);
  const diags = error instanceof ApiError ? (error.body.diagnostics ?? []) : [];
  return (
    <div className="error" role="alert">
      {msg}
      {diags.length > 0 && (
        <ul>
          {diags.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TaskLink({ id, children }: { id: string; children?: ReactNode }) {
  return <Link to={`/tasks/${id}`}>{children ?? <code>{shortId(id)}</code>}</Link>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** Open gates, decisions and "your turn": what this task waits on you for. */
export function openQuestions(t: TaskView) {
  return t.questions?.filter((q) => q.answer === undefined) ?? [];
}

/** A question's kind, also for an ofrd from before questions had one. */
export function kindOf(q: QuestionView): QuestionKind {
  return q.kind ?? (q.gate ? "gate" : "decision");
}

/** The foreman's open "your turn", if the task waits for your message. */
export function openReply(t: TaskView): QuestionView | undefined {
  return openQuestions(t).find((q) => kindOf(q) === "reply");
}

/** What a question is, in a word or two: Gate, Decision or Your turn. */
export function questionLabel(q: QuestionView): string {
  return { gate: "Gate", decision: "Decision", reply: "Your turn" }[kindOf(q)];
}

/**
 * Whether a task is a conversation with the foreman, as ofrd decides: the
 * foreman runs it and a person can reply (started by hand or in a thread).
 */
export function isConversation(t: TaskView, foreman: string | undefined): boolean {
  if (t.questions?.some((q) => kindOf(q) === "reply")) return true;
  const root = t.runs.find((r) => !r.parent);
  return !!foreman && root?.worker === foreman && (!t.trigger || !!t.trigger.thread);
}

/** A task's title: the first line of its prompt. */
export function title(t: TaskView, max = 80): string {
  return firstLine(t.prompt.trim(), max) || shortId(t.id);
}

/** Who or what started the task, in a few words. */
export function startedBy(t: TaskView): string {
  const tr = t.trigger;
  if (!tr) return "You";
  if (tr.schedule) return "Schedule";
  if (tr.webhook) return `Webhook ${tr.webhook}`;
  if (tr.provider === "github") return "GitHub";
  if (tr.provider === "slack") return "Slack";
  if (tr.provider) return tr.provider;
  return tr.firedBy ? `${tr.firedBy} (fired ${tr.automation})` : `Automation ${tr.automation}`;
}

export function isToday(time: string | undefined, now = new Date()): boolean {
  if (!time) return false;
  const d = new Date(time);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

/** Where a task is: the stage (and gate) it is at, or the worker. */
export function where(t: TaskView): string {
  const q = openQuestions(t)[0];
  if (q && kindOf(q) === "reply") return "foreman";
  if (q) return q.gate ? `${q.stage} → ${q.gate}` : `at ${q.stage}, no edge held`;
  if (t.stageDisplay || t.stage) return (t.stageDisplay ?? t.stage)!;
  if (t.target.worker) return `worker ${t.target.worker}`;
  return "foreman";
}

/** What a task waits on you for, in a word or two. */
export function waitReason(t: TaskView): string | undefined {
  const q = openQuestions(t)[0];
  if (!q) return undefined;
  if (kindOf(q) === "reply") return "Your turn";
  return q.gate ? `Gate: ${q.gate}` : "Decision: no edge held";
}
