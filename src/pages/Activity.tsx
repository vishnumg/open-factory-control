// Everything ofrd did, newest first, live. By default only what people and
// state changes say; "Everything" adds messages and tool calls.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { Activity as Item } from "../api/types";
import { ErrorText, TaskLink } from "../components/bits";

const KEEP = 300;
const NOISY = new Set(["message", "tool_call", "tool_result", "setup_command", "harness_started", "sandbox_ready", "repo_checked_out"]);

function summary(a: Item): string {
  switch (a.kind) {
    case "task_submitted":
      return a.trigger ? `submitted by automation ${a.trigger.automation}` : "submitted";
    case "run_state":
      return `${a.worker} ${a.state}${a.reason ? `: ${a.reason}` : ""}`;
    case "stage_started":
      return `${a.stage} started (${a.worker})`;
    case "stage_finished":
      return `${a.stage} → ${a.to}`;
    case "gate_opened":
      return `gate ${a.gate} at ${a.stage}: ${a.prompt}`;
    case "decision_asked":
      return `decision at ${a.stage}: ${a.prompt}`;
    case "answered":
      return `${a.answer}${a.by ? ` by ${a.by}` : ""}`;
    case "result":
      return `${a.is_error ? "error" : "done"}${a.cost_usd !== undefined ? ` · $${a.cost_usd.toFixed(2)}` : ""}`;
    case "notice":
      return a.message;
    case "egress_blocked":
      return `egress blocked: ${a.host}`;
    case "message":
      return a.text.split("\n")[0];
    case "tool_call":
      return a.name;
    case "tool_result":
      return a.is_error ? "error" : a.output.split("\n")[0];
    case "setup_command":
      return `$ ${a.command} (exit ${a.exit_code})`;
    case "harness_started":
      return `${a.harness}${a.model ? ` ${a.model}` : ""}`;
    case "sandbox_ready":
      return a.image;
    case "repo_checked_out":
      return `${a.repo} at ${a.commit.slice(0, 10)}`;
    default:
      return "";
  }
}

function bad(a: Item): boolean {
  return (
    (a.kind === "run_state" && (a.state === "FAILED" || a.state === "ERROR")) ||
    (a.kind === "result" && a.is_error) ||
    (a.kind === "tool_result" && !!a.is_error) ||
    a.kind === "egress_blocked"
  );
}

export function ActivityPage() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const everything = params.get("show") === "all";
  const factory = params.get("factory") ?? "";
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setItems([]);
    const abort = new AbortController();
    let pending: Item[] = [];
    let timer = 0;
    const flush = () => {
      timer = 0;
      const batch = pending;
      pending = [];
      setItems((prev) => [...prev, ...batch].slice(-KEEP * 4));
    };
    client.followActivity(
      { factory: factory || undefined },
      (a) => {
        setError(null);
        pending.push(a);
        if (!timer) timer = window.setTimeout(flush, 100);
      },
      abort.signal,
      setError,
    );
    return () => {
      abort.abort();
      if (timer) clearTimeout(timer);
    };
  }, [client, factory]);

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  const shown = items
    .filter((a) => everything || !NOISY.has(a.kind))
    .slice(-KEEP)
    .reverse();

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Activity</h1>
          <p>Everything ofrd records, live, across factories, newest first. <code>ofr attach</code> shows the same for one task.</p>
        </div>
        <div className="row">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={!everything} className={!everything ? "tab active" : "tab"} onClick={() => set("show", "")}>
              People and state
            </button>
            <button type="button" role="tab" aria-selected={everything} className={everything ? "tab active" : "tab"} onClick={() => set("show", "all")}>
              Everything
            </button>
          </div>
          <select aria-label="Factory" value={factory} onChange={(e) => set("factory", e.target.value)}>
            <option value="">All factories</option>
            {factories.data?.map((f) => (
              <option key={f.name} value={f.name}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ErrorText error={error} />
      {shown.length === 0 ? (
        <p className="empty">Nothing yet.</p>
      ) : (
        <div className="table-box">
          {shown.map((a) => (
            <div
              key={a.seq}
              className={`act-row${bad(a) ? " bad" : ""}${a.kind === "gate_opened" || a.kind === "decision_asked" ? " ask" : ""}`}
            >
              <span className="muted" title={new Date(a.time).toLocaleString()}>
                {new Date(a.time).toLocaleTimeString()}
              </span>
              <span className="kind">{a.kind.replace(/_/g, " ")}</span>
              <span>
                <TaskLink id={a.task} /> <span className="muted">{a.factory}</span>
              </span>
              <span className="prompt-cell">{summary(a)}</span>
            </div>
          ))}
        </div>
      )}
      {items.length > 0 && <p className="muted small">Showing the latest {shown.length}; older items are on each task's page.</p>}
    </div>
  );
}
