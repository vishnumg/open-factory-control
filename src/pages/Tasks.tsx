// Every task, newest first: a list with filters, or a board with one column
// per blueprint stage. The board only shows where tasks are; it has no dragging.

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useClient } from "../connection";
import { isFinal, type RunState, type TaskView } from "../api/types";
import {
  Ago,
  Empty,
  ErrorText,
  StateBadge,
  cost,
  isToday,
  money,
  startedBy,
  targetText,
  title,
  waitingOnYou,
} from "../components/bits";

const FILTERS: { key: string; label: string; states: RunState[] }[] = [
  { key: "active", label: "Active", states: ["QUEUED", "INPROGRESS", "BLOCKED"] },
  { key: "blocked", label: "Blocked", states: ["BLOCKED"] },
  { key: "failed", label: "Failed", states: ["FAILED", "ERROR"] },
  { key: "complete", label: "Complete", states: ["SUCCEEDED", "CANCELLED"] },
  { key: "all", label: "All", states: [] },
];
const PAGE = 50;

function stageOf(t: TaskView): string | undefined {
  return t.stageDisplay ?? t.stage;
}

/** Board columns: queued, each stage in the order tasks reached it, the foreman, ended today. */
export function columns(tasks: TaskView[]): { name: string; tasks: TaskView[] }[] {
  const live = tasks.filter((t) => !isFinal(t.state));
  const ended = tasks.filter((t) => isFinal(t.state) && isToday(t.finishedAt));
  const stages: string[] = [];
  for (const t of [...live].reverse()) {
    const s = stageOf(t);
    if (t.state !== "QUEUED" && s && !stages.includes(s)) stages.push(s);
  }
  return [
    { name: "Queued", tasks: live.filter((t) => t.state === "QUEUED") },
    ...stages.map((s) => ({ name: s, tasks: live.filter((t) => t.state !== "QUEUED" && stageOf(t) === s) })),
    { name: "With the foreman", tasks: live.filter((t) => t.state !== "QUEUED" && !stageOf(t)) },
    { name: "Ended today", tasks: ended },
  ];
}

function Board({ factory }: { factory: string }) {
  const client = useClient();
  const tasks = useQuery({
    queryKey: ["tasks", "board", factory],
    queryFn: () => client.tasks({ factory: factory || undefined, limit: 200 }),
    refetchInterval: 3000,
  });
  if (tasks.error) return <ErrorText error={tasks.error} />;
  if (!tasks.data) return <p className="muted">Loading…</p>;
  return (
    <div className="board">
      {columns(tasks.data).map((c) => (
        <section key={c.name} className="column" aria-label={c.name}>
          <h2>
            {c.name} <span>{c.tasks.length}</span>
          </h2>
          {c.tasks.map((t) => (
            <Link
              key={t.id}
              to={`/tasks/${t.id}`}
              className={`mini${waitingOnYou(t) ? " waiting" : ""}${t.state === "FAILED" || t.state === "ERROR" ? " failed" : ""}`}
            >
              <b>{title(t, 60)}</b>
              <span className="muted">
                {factory ? "" : `${t.factory} · `}
                {startedBy(t)} · <Ago time={t.createdAt} />
              </span>
              <span>
                <StateBadge state={t.state} /> {waitingOnYou(t) && <span className="badge amber">waiting on you</span>}{" "}
                {money(cost(t))}
              </span>
            </Link>
          ))}
        </section>
      ))}
    </div>
  );
}

function List({ factory, filter, set }: { factory: string; filter: (typeof FILTERS)[number]; set: (k: string, v: string) => void }) {
  const client = useClient();
  const tasks = useInfiniteQuery({
    queryKey: ["tasks", "list", filter.key, factory],
    queryFn: ({ pageParam }) =>
      client.tasks({ states: filter.states, factory: factory || undefined, before: pageParam, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    refetchInterval: 5000,
  });
  const rows = tasks.data?.pages.flat() ?? [];
  return (
    <>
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
      <ErrorText error={tasks.error} />
      {tasks.isSuccess && rows.length === 0 && <Empty>No tasks here.</Empty>}
      {rows.length > 0 && (
        <div className="card flush">
          <table className="tasks">
            <thead>
              <tr>
                <th>Task</th>
                <th>State</th>
                <th>Factory</th>
                <th>Target</th>
                <th>Started by</th>
                <th className="num">Cost</th>
                <th className="num">Started</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="prompt-cell">
                    <Link to={`/tasks/${t.id}`}>{title(t, 90)}</Link>
                  </td>
                  <td>
                    <StateBadge state={t.state} />
                    {waitingOnYou(t) && <span className="badge amber">waiting on you</span>}
                    {stageOf(t) && <div className="muted small">{stageOf(t)}</div>}
                  </td>
                  <td>{t.factory}</td>
                  <td>{targetText(t.target)}</td>
                  <td>{startedBy(t)}</td>
                  <td className="num">{money(cost(t))}</td>
                  <td className="num muted">
                    <Ago time={t.createdAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tasks.hasNextPage && (
        <button type="button" className="secondary" onClick={() => tasks.fetchNextPage()} disabled={tasks.isFetchingNextPage}>
          Load more
        </button>
      )}
    </>
  );
}

export function Tasks() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const board = params.get("view") === "board";
  const filter = FILTERS.find((f) => f.key === params.get("show")) ?? FILTERS[0];
  const factory = params.get("factory") ?? "";
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  const viewLink = (view: string) => {
    const next = new URLSearchParams(params);
    if (view) next.set("view", view);
    else next.delete("view");
    return `/tasks?${next}`;
  };

  return (
    <div className={board ? "page wide" : "page"}>
      <div className="page-head">
        <div>
          <h1>Tasks</h1>
          <p>{board ? "Where each task is in its factory's blueprint. Amber cards wait on you." : "Every task, newest first."}</p>
        </div>
        <div className="row">
          <select aria-label="Factory" value={factory} onChange={(e) => set("factory", e.target.value)}>
            <option value="">All factories</option>
            {factories.data?.map((f) => (
              <option key={f.name} value={f.name}>
                {f.name}
              </option>
            ))}
          </select>
          <div className="switch">
            <Link to={viewLink("")} className={board ? "" : "active"}>
              List
            </Link>
            <Link to={viewLink("board")} className={board ? "active" : ""}>
              Board
            </Link>
          </div>
        </div>
      </div>
      {board ? <Board factory={factory} /> : <List factory={factory} filter={filter} set={set} />}
    </div>
  );
}
