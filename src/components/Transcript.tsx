// A run's activity as a readable transcript. Agent text is untrusted: it is
// rendered as text or as Markdown without raw HTML, never as HTML.

import { useState } from "react";
import type { Activity } from "../api/types";
import { Markdown } from "./Markdown";

function Fold({ title, body, error }: { title: string; body: string; error?: boolean }) {
  const [open, setOpen] = useState(false);
  const long = body.length > 240 || body.includes("\n");
  return (
    <div className={`fold${error ? " is-error" : ""}`}>
      <button type="button" className="fold-title" onClick={() => setOpen(!open)} aria-expanded={open}>
        {title}
      </button>
      {(open || !long) && body && <pre>{body}</pre>}
      {!open && long && <pre className="preview">{body.slice(0, 200)}…</pre>}
    </div>
  );
}

/** Who ended a conversation, in words. */
export function endedBy(by: string): string {
  if (by === "foreman") return "The foreman ended the task";
  if (by === "idle") return "Nobody wrote for a while, so the task ended";
  return `${by} ended the task`;
}

export function ActivityItem({ a }: { a: Activity }) {
  switch (a.kind) {
    case "task_submitted":
      return <div className="item meta">Task submitted{a.trigger ? ` by automation ${a.trigger.automation}` : ""}</div>;
    case "run_state":
      return (
        <div className="item meta">
          {a.worker} is <strong>{a.state}</strong>
          {a.reason && <>: {a.reason}</>}
        </div>
      );
    case "sandbox_ready":
      return <div className="item meta">Sandbox ready ({a.image})</div>;
    case "repo_checked_out":
      return (
        <div className="item meta">
          Checked out {a.repo} at <code>{a.commit.slice(0, 10)}</code> into {a.path}
        </div>
      );
    case "setup_command":
      return <Fold title={`$ ${a.command} (exit ${a.exit_code})`} body={a.output ?? ""} error={a.exit_code !== 0} />;
    case "egress_blocked":
      return <div className="item meta bad">Egress blocked: {a.host} is not in the run's networkPolicy</div>;
    case "notice":
      return <div className="item meta">{a.message}</div>;
    case "harness_started":
      return (
        <div className="item meta">
          {a.harness} started{a.model ? ` with ${a.model}` : ""}
        </div>
      );
    case "message":
      return <Markdown className="item message" text={a.text} />;
    case "tool_call":
      return <Fold title={`Tool: ${a.name}`} body={JSON.stringify(a.input, null, 2)} />;
    case "tool_result":
      return <Fold title={a.is_error ? "Tool error" : "Tool result"} body={a.output} error={a.is_error} />;
    case "stage_started":
      return (
        <div className="item stage">
          Stage <strong>{a.stage}</strong> started ({a.worker}, {a.execution})
        </div>
      );
    case "stage_finished":
      return (
        <div className="item stage">
          Stage <strong>{a.stage}</strong> finished, going to <strong>{a.to}</strong>
        </div>
      );
    case "gate_opened":
      return (
        <div className="item ask">
          Gate <strong>{a.gate}</strong> opened at {a.stage}: {a.prompt}
        </div>
      );
    case "decision_asked":
      return (
        <div className="item ask">
          Asked at {a.stage}: {a.prompt}
        </div>
      );
    case "answered":
      return (
        <div className="item ask">
          Answered <strong>{a.answer}</strong>
          {a.by && <> by {a.by}</>}
        </div>
      );
    case "your_turn":
      return <div className="item ask">Your turn: the foreman waits for your message</div>;
    case "user_message":
      return (
        <div className="item ask">
          {a.by ?? "Someone"} wrote{a.queued ? " (for the foreman's next turn)" : ""}: {a.text}
        </div>
      );
    case "conversation_ended":
      return (
        <div className="item meta">
          {endedBy(a.by)}
          {a.summary && <>: {a.summary}</>}
        </div>
      );
    case "result":
      return (
        <div className={`item result${a.is_error ? " is-error" : ""}`}>
          <div className="label">
            Result
            {a.cost_usd !== undefined && ` · $${a.cost_usd.toFixed(2)}`}
            {a.turns !== undefined && ` · ${a.turns} turns`}
            {a.duration_ms !== undefined && ` · ${Math.round(a.duration_ms / 1000)}s`}
          </div>
          {a.text && <Markdown className="message" text={a.text} />}
        </div>
      );
    default:
      return <div className="item meta">{(a as { kind: string }).kind.replace(/_/g, " ")}</div>;
  }
}

export function Transcript({ items }: { items: Activity[] }) {
  if (!items.length) return <p className="empty">Nothing yet.</p>;
  return (
    <div className="transcript">
      {items.map((a) => (
        <ActivityItem key={a.seq} a={a} />
      ))}
    </div>
  );
}
