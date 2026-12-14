// Every task, newest first, by state and factory.

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { RunState } from "../api/types";
import { Ago, Empty, ErrorText, StateBadge, TaskLink, cost, firstLine, money, targetText } from "../components/bits";

const FILTERS: { key: string; label: string; states: RunState[] }[] = [
  { key: "active", label: "Active", states: ["QUEUED", "INPROGRESS", "BLOCKED"] },
  { key: "blocked", label: "Blocked", states: ["BLOCKED"] },
  { key: "failed", label: "Failed", states: ["FAILED", "ERROR"] },
  { key: "complete", label: "Complete", states: ["SUCCEEDED", "CANCELLED"] },
  { key: "all", label: "All", states: [] },
];
const PAGE = 50;

export function Tasks() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.key === params.get("show")) ?? FILTERS[0];
  const factory = params.get("factory") ?? "";
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const tasks = useInfiniteQuery({
    queryKey: ["tasks", "list", filter.key, factory],
    queryFn: ({ pageParam }) =>
      client.tasks({ states: filter.states, factory: factory || undefined, before: pageParam, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    refetchInterval: 5000,
  });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  const rows = tasks.data?.pages.flat() ?? [];

  return (
    <div className="page">
      <h1>Tasks</h1>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {FILTERS.map((f) => (
            <button
              type="button"
              role="tab"
              key={f.key}
              aria-selected={f.key === filter.key}
              className={f.key === filter.key ? "tab active" : "tab"}
              onClick={() => set("show", f.key === "active" ? "" : f.key)}
            >
              {f.label}
            </button>
          ))}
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
      <ErrorText error={tasks.error} />
      {tasks.isSuccess && rows.length === 0 && <Empty>No tasks here.</Empty>}
      {rows.length > 0 && (
        <table className="tasks">
          <thead>
            <tr>
              <th>Task</th>
              <th>State</th>
              <th>Factory</th>
              <th>Target</th>
              <th>Prompt</th>
              <th>Cost</th>
              <th>Started</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <TaskLink id={t.id} />
                </td>
                <td>
                  <StateBadge state={t.state} />
                  {(t.stageDisplay || t.stage) && <div className="muted">{t.stageDisplay ?? t.stage}</div>}
                </td>
                <td>{t.factory}</td>
                <td>{targetText(t.target)}</td>
                <td className="prompt-cell">{firstLine(t.prompt, 100)}</td>
                <td>{money(cost(t))}</td>
                <td>
                  <Ago time={t.createdAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tasks.hasNextPage && (
        <button type="button" className="secondary" onClick={() => tasks.fetchNextPage()} disabled={tasks.isFetchingNextPage}>
          Load more
        </button>
      )}
    </div>
  );
}
