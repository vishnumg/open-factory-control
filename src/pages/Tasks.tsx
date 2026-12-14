// Every task, newest first, as a list or as a board. On the board, one
// factory's tasks sit in a column per blueprint stage; across factories the
// columns are states. Cards do not drag: a task moves when its stage finishes
// or someone answers its gate.

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { RunState, TaskView } from "../api/types";
import { Ago, Empty, ErrorText, StateBadge, TaskLink, cost, firstLine, money, targetText } from "../components/bits";

const FILTERS: { key: string; label: string; states: RunState[] }[] = [
  { key: "active", label: "Active", states: ["QUEUED", "INPROGRESS", "BLOCKED"] },
  { key: "blocked", label: "Waiting on you", states: ["BLOCKED"] },
  { key: "failed", label: "Failed", states: ["FAILED", "ERROR"] },
  { key: "complete", label: "Done", states: ["SUCCEEDED", "CANCELLED"] },
  { key: "all", label: "All", states: [] },
];
const PAGE = 50;
const BOARD_LIMIT = 200;

export interface Column {
  key: string;
  name: string;
  sub?: string;
  tasks: TaskView[];
}

const FAILED: RunState[] = ["FAILED", "ERROR"];
const DONE: RunState[] = ["SUCCEEDED", "CANCELLED"];

/**
 * The board's columns. With `byStage`, unfinished tasks go to the column of
 * the stage they are at (or "With the foreman" when they are at none), in the
 * order stages first appear; finished tasks go to Failed and Done. Otherwise
 * the columns are states. Empty columns are kept so the board's shape holds.
 */
export function boardColumns(tasks: TaskView[], byStage: boolean): Column[] {
  const failed = tasks.filter((t) => FAILED.includes(t.state));
  const done = tasks.filter((t) => DONE.includes(t.state));
  const open = tasks.filter((t) => !FAILED.includes(t.state) && !DONE.includes(t.state));
  const tail: Column[] = [
    { key: "failed", name: "Failed", tasks: failed },
    { key: "done", name: "Done", tasks: done },
  ];
  if (!byStage) {
    return [
      { key: "waiting", name: "Waiting on you", tasks: open.filter((t) => t.state === "BLOCKED") },
      { key: "queued", name: "Queued", tasks: open.filter((t) => t.state === "QUEUED") },
      { key: "running", name: "Running", tasks: open.filter((t) => t.state === "INPROGRESS") },
      ...tail,
    ];
  }
  const stages: string[] = [];
  // Oldest first, so a blueprint's early stages tend to come first.
  const add = (s: string | undefined) => s && !stages.includes(s) && stages.push(s);
  // Stages runs ran in, in the order they ran; then stages tasks only sit at,
  // such as where a finished blueprint hands off.
  for (const t of [...tasks].reverse()) {
    [...t.runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).forEach((r) => add(r.stage));
  }
  for (const t of tasks) add(t.stage);
  return [
    { key: "foreman", name: "With the foreman", sub: "Not in a stage", tasks: open.filter((t) => !t.stage) },
    ...stages.map((s) => ({ key: `stage-${s}`, name: s, sub: "stage", tasks: open.filter((t) => t.stage === s) })),
    ...tail,
  ];
}

function Card({ t }: { t: TaskView }) {
  const waiting = t.questions?.some((q) => q.answer === undefined);
  return (
    <Link to={`/tasks/${t.id}`} className={waiting ? "tcard waiting" : "tcard"}>
      <span style={{ fontWeight: 500 }}>{firstLine(t.prompt, 90)}</span>
      <span className="meta">
        <StateBadge state={t.state} />
        {t.factory} · <Ago time={t.createdAt} />
        {cost(t) !== undefined && <> · {money(cost(t))}</>}
      </span>
    </Link>
  );
}

function Board({ factory }: { factory: string }) {
  const client = useClient();
  const tasks = useQuery({
    queryKey: ["tasks", "board", factory],
    queryFn: () => client.tasks({ factory: factory || undefined, limit: BOARD_LIMIT }),
    refetchInterval: 5000,
  });
  const cols = boardColumns(tasks.data ?? [], !!factory);
  return (
    <>
      <p className="hint">
        {factory
          ? `${factory}'s tasks by the stage they are at.`
          : "Tasks by state. Choose a factory to see its blueprint's stages as columns."}{" "}
        Cards don't drag: a task moves when its stage finishes or you answer its gate.
      </p>
      <ErrorText error={tasks.error} />
      <div className="board">
        {cols.map((c) => (
          <section key={c.key} className="column" aria-label={c.name}>
            <h2>
              {c.name} <span className="muted">{c.tasks.length}</span>
            </h2>
            {c.sub && <div className="sub">{c.sub}</div>}
            {c.tasks.map((t) => (
              <Card key={t.id} t={t} />
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

function List({ filter, factory }: { filter: (typeof FILTERS)[number]; factory: string }) {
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
      <ErrorText error={tasks.error} />
      {tasks.isSuccess && rows.length === 0 && <Empty>No tasks here.</Empty>}
      {rows.length > 0 && (
        <div className="table-box">
          <table className="tasks">
            <thead>
              <tr>
                <th>Task</th>
                <th>State</th>
                <th>Factory</th>
                <th>Target</th>
                <th>Cost</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="prompt-cell">
                    <TaskLink id={t.id}>{firstLine(t.prompt, 100)}</TaskLink>
                  </td>
                  <td>
                    <StateBadge state={t.state} />
                    {(t.stageDisplay || t.stage) && <div className="muted">{t.stageDisplay ?? t.stage}</div>}
                  </td>
                  <td>{t.factory}</td>
                  <td>{targetText(t.target)}</td>
                  <td>{money(cost(t))}</td>
                  <td>
                    <Ago time={t.createdAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tasks.hasNextPage && (
        <p>
          <button type="button" className="secondary" onClick={() => tasks.fetchNextPage()} disabled={tasks.isFetchingNextPage}>
            Load more
          </button>
        </p>
      )}
    </>
  );
}

export function Tasks() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.key === params.get("show")) ?? FILTERS[0];
  const factory = params.get("factory") ?? "";
  const board = params.get("view") !== "list";
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };

  return (
    <div className={board ? "page wide" : "page"}>
      <div className="page-head">
        <h1>Tasks</h1>
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={!board} onClick={() => set("view", "list")}>
            List
          </button>
          <button type="button" aria-pressed={board} onClick={() => set("view", "")}>
            Board
          </button>
        </div>
      </div>
      <div className="toolbar">
        {!board ? (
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
        ) : (
          <span />
        )}
        <select aria-label="Factory" value={factory} onChange={(e) => set("factory", e.target.value)}>
          <option value="">All factories</option>
          {factories.data?.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      {board ? <Board factory={factory} /> : <List filter={filter} factory={factory} />}
    </div>
  );
}
