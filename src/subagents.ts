// Subagents a run's agent starts inside its session, such as Claude Code's
// Agent tool. They may keep working after the agent's turn ends, so each is
// shown on its own, with its own messages and tool calls, instead of mixed
// into the agent's.

import { isFinal, type Activity, type RunView } from "./api/types";

export type SubagentStatus = "running" | "completed" | "failed" | "stopped";

export interface Subagent {
  id: string;
  run?: string;
  description: string;
  status: SubagentStatus;
  /** What it is doing now, while it runs. */
  activity?: string;
  /** Its final report. */
  summary?: string;
  /** Where it first shows in the activity stream. */
  firstSeq: number;
  /** Its own messages, tool calls and results. */
  items: Activity[];
}

/** The subagent an item belongs to, if any. */
export function agentOf(a: Activity): string | undefined {
  return a.kind === "message" || a.kind === "tool_call" || a.kind === "tool_result" ? a.agent : undefined;
}

/** Every subagent in the stream, in the order they started. */
export function subagents(items: Activity[]): Subagent[] {
  const byId = new Map<string, Subagent>();
  const descriptions = new Map<string, string>();
  for (const a of items) {
    // The call that started a subagent says what it is for.
    if (a.kind === "tool_call" && a.input && typeof a.input === "object") {
      const d = (a.input as Record<string, unknown>).description;
      if (typeof d === "string" && d) descriptions.set(a.id, d);
    }
    const id = a.kind === "subagent" ? a.id : agentOf(a);
    if (!id) continue;
    let s = byId.get(id);
    if (!s) {
      s = { id, run: a.run, description: descriptions.get(id) ?? "Subagent", status: "running", firstSeq: a.seq, items: [] };
      byId.set(id, s);
    }
    if (a.kind === "subagent") {
      if (a.description) s.description = a.description;
      s.status = a.status;
      if (a.status === "running") {
        if (a.activity) s.activity = a.activity;
      } else {
        s.activity = undefined;
        if (a.summary) s.summary = a.summary;
      }
    } else s.items.push(a);
  }
  return [...byId.values()].sort((a, b) => a.firstSeq - b.firstSeq);
}

/** Subagents still working. */
export function working(list: Subagent[]): Subagent[] {
  return list.filter((s) => s.status === "running");
}

/** Subagents of a run that ended cannot still be working, whatever was last heard. */
export function settle(list: Subagent[], runs: RunView[]): Subagent[] {
  const ended = new Set(runs.filter((r) => isFinal(r.state)).map((r) => r.id));
  return list.map((s) => (s.status === "running" && s.run && ended.has(s.run) ? { ...s, status: "stopped", activity: undefined } : s));
}
