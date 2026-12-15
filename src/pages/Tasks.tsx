// Every task, newest first, as a list or as a board. On the board, one
// factory's tasks sit in a column per blueprint stage; across factories the
// columns are states. Cards do not drag: a task moves when its stage finishes
// or someone answers its gate.

import { useState } from "react";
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
  firstLine,
  isToday,
  money,
  openReply,
  startedBy,
  title,
  waitReason,
  where,
} from "../components/bits";
import { waitingOnYou as waitingList } from "./Home";

const waitingOnYou = (t: TaskView) => waitingList([t]).length > 0;

const FILTERS: { key: string; label: string; states: RunState[] }[] = [
  { key: "all", label: "All", states: [] },
  { key: "blocked", label: "Waiting on you", states: ["BLOCKED"] },
  { key: "running", label: "Running", states: ["QUEUED", "INPROGRESS"] },
  { key: "failed", label: "Failed", states: ["FAILED", "ERROR"] },
  { key: "complete", label: "Done", states: ["SUCCEEDED", "CANCELLED"] },
];
const PAGE = 50;
const BOARD_LIMIT = 200;
const ALL = "*";

export interface Column {
  key: string;
  name: string;
  narrow?: boolean;
  tasks: TaskView[];
}

const FAILED: RunState[] = ["FAILED", "ERROR"];

/**
 * The board's columns. With `byStage` (one factory with a blueprint), open
 * tasks sit in the column of their stage, or "With the foreman" before they
 * reach one; stages come in the order tasks reached them. A task that failed
 * today stays, red, in the stage it failed at; other tasks that ended today go
 * to "Ended today". Otherwise the columns are states. Older ended tasks are
 * only in the list, and `hidden` counts them.
 */
export function boardColumns(tasks: TaskView[], byStage: boolean, now = new Date()): { columns: Column[]; hidden: number } {
  const open = tasks.filter((t) => !isFinal(t.state));
  const today = tasks.filter((t) => isFinal(t.state) && isToday(t.finishedAt, now));
  const hidden = tasks.length - open.length - today.length;
  if (!byStage) {
    return {
      hidden,
      columns: [
        { key: "queued", name: "Queued", tasks: open.filter((t) => t.state === "QUEUED") },
        { key: "working", name: "Working", tasks: open.filter((t) => t.state === "INPROGRESS" || (t.state === "BLOCKED" && !waitingOnYou(t))) },
        { key: "waiting", name: "Waiting on you", tasks: open.filter(waitingOnYou) },
        { key: "ended", name: "Ended today", tasks: today },
      ],
    };
  }
  const failedAtStage = today.filter((t) => FAILED.includes(t.state) && t.stage);
  const placed = [...open.filter((t) => t.stage), ...failedAtStage];
  const stages: string[] = [];
  // Each task's stages, in the order its runs ran them, then where it sits.
  // A stage new to the board goes right after the stage the task was at
  // before it, so one task that only reached a later stage can't put it first.
  for (const t of [...tasks].reverse()) {
    const seq = [...t.runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((r) => r.stage);
    if (placed.includes(t)) seq.push(t.stage);
    const known = seq.filter((s): s is string => !!s);
    let prev = -1;
    known.forEach((s, i) => {
      let at = stages.indexOf(s);
      if (at < 0) {
        // After the task's previous stage; or, first in the task, before the
        // first of its later stages the board already has; else at the end.
        const later = known.slice(i + 1).map((x) => stages.indexOf(x)).filter((x) => x >= 0);
        at = prev >= 0 ? prev + 1 : later.length ? Math.min(...later) : stages.length;
        stages.splice(at, 0, s);
      }
      prev = at;
    });
  }
  return {
    hidden,
    columns: [
      { key: "foreman", name: "With the foreman", narrow: true, tasks: open.filter((t) => !t.stage) },
      ...stages.map((s) => ({ key: `stage-${s}`, name: s, tasks: placed.filter((t) => t.stage === s) })),
      { key: "ended", name: "Ended today", tasks: today.filter((t) => !failedAtStage.includes(t)) },
    ],
  };
}

function Card({ t, showFactory }: { t: TaskView; showFactory: boolean }) {
  const why = waitReason(t);
  const failed = FAILED.includes(t.state);
  const reason = failed ? t.runs.find((r) => r.reason)?.reason : undefined;
  return (
    <Link to={`/tasks/${t.id}`} className={why ? "tcard waiting" : failed ? "tcard failed" : "tcard"}>
      <span style={{ fontWeight: 500 }}>{title(t, 90)}</span>
      {why && <span className="why">{why}</span>}
      <span className="meta">
        <StateBadge state={t.state} />
        {reason && <> {firstLine(reason, 60)} ·</>} {showFactory && `${t.factory} · `}
        {startedBy(t)} · <Ago time={t.finishedAt ?? t.createdAt} />
        {cost(t) !== undefined && <> · {money(cost(t))}</>}
      </span>
    </Link>
  );
}

function Board({ factory, byStage }: { factory: string; byStage: boolean }) {
  const client = useClient();
  const tasks = useQuery({
    queryKey: ["tasks", "board", factory],
    queryFn: () => client.tasks({ factory: factory || undefined, limit: BOARD_LIMIT }),
    refetchInterval: 5000,
  });
  const { columns, hidden } = boardColumns(tasks.data ?? [], byStage);
  return (
    <>
      <p className="hint">
        {byStage
          ? `One column per blueprint stage of ${factory}. A card moves when the foreman takes an edge; you can't drag cards, because the blueprint decides where work goes.`
          : factory
            ? `${factory} has no blueprint, so its tasks sit in columns by state.`
            : "Tasks by state across factories. Choose a factory to see its blueprint's stages as columns."}{" "}
        Amber cards wait on you.
      </p>
      <ErrorText error={tasks.error} />
      <div className="board">
        {columns.map((c) => (
          <section key={c.key} className={c.narrow ? "column narrow" : "column"} aria-label={c.name}>
            <h2>
              {c.name} <span className="muted">{c.tasks.length}</span>
            </h2>
            {c.tasks.length === 0 && <span className="muted">Nothing here</span>}
            {c.tasks.map((t) => (
              <Card key={t.id} t={t} showFactory={!factory} />
            ))}
            {c.key === "ended" && hidden > 0 && (
              <Link to={`/tasks?view=list${factory ? `&factory=${encodeURIComponent(factory)}` : ""}`} className="muted">
                {hidden} older in the list
              </Link>
            )}
          </section>
        ))}
      </div>
    </>
  );
}

function List({ filter, factory, search }: { filter: (typeof FILTERS)[number]; factory: string; search: string }) {
  const client = useClient();
  const tasks = useInfiniteQuery({
    queryKey: ["tasks", "list", filter.key, factory],
    queryFn: ({ pageParam }) =>
      client.tasks({ states: filter.states, factory: factory || undefined, before: pageParam, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    refetchInterval: 5000,
  });
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (tasks.data?.pages.flat() ?? [])
    .filter((t) => filter.key !== "blocked" || waitingOnYou(t))
    .filter((t) => words.every((w) => `${t.prompt} ${t.factory} ${t.id}`.toLowerCase().includes(w)));
  return (
    <>
      <ErrorText error={tasks.error} />
      {tasks.isSuccess && rows.length === 0 && <Empty>{words.length ? "No loaded task matches." : "No tasks here."}</Empty>}
      {rows.length > 0 && (
        <div className="table-box">
          <table className="tasks">
            <thead>
              <tr>
                <th>Task</th>
                <th>Factory</th>
                <th>Started by</th>
                <th>Where</th>
                <th>State</th>
                <th>Cost</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="prompt-cell">
                    <Link to={`/tasks/${t.id}`}>{title(t, 100)}</Link>
                  </td>
                  <td>{t.factory}</td>
                  <td>{startedBy(t)}</td>
                  <td>{where(t)}</td>
                  <td>
                    {waitingOnYou(t) ? (
                      <span className="badge state-blocked">{openReply(t) ? "Your turn" : "Waiting on you"}</span>
                    ) : (
                      <StateBadge state={t.state} />
                    )}
                  </td>
                  <td>{money(cost(t))}</td>
                  <td>
                    <Ago time={updated(t)} />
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

/** The latest time anything about the task changed that the list knows of. */
function updated(t: TaskView): string {
  const times = [t.createdAt, t.finishedAt, ...t.runs.flatMap((r) => [r.createdAt, r.finishedAt]), ...(t.questions ?? []).flatMap((q) => [q.openedAt, q.answeredAt])];
  return times.filter((x): x is string => !!x).sort().at(-1) ?? t.createdAt;
}

export function Tasks() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.key === params.get("show")) ?? FILTERS[0];
  const board = params.get("view") !== "list";
  const [search, setSearch] = useState("");
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const chosen = params.get("factory");
  // The board shows one factory's blueprint by default: the first that has one.
  const boardFactory =
    chosen === ALL ? "" : (chosen ?? factories.data?.find((f) => f.hasBlueprint)?.name ?? factories.data?.[0]?.name ?? "");
  const factory = board ? boardFactory : chosen === ALL ? "" : (chosen ?? "");
  const byStage = !!factories.data?.find((f) => f.name === factory)?.hasBlueprint;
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
          <div className="row">
            <input
              type="search"
              className="search"
              aria-label="Search tasks"
              placeholder="Search tasks"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="tabs" role="tablist">
              {FILTERS.map((f) => (
                <button
                  type="button"
                  role="tab"
                  key={f.key}
                  aria-selected={f.key === filter.key}
                  className={f.key === filter.key ? "tab active" : "tab"}
                  onClick={() => set("show", f.key === "all" ? "" : f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <span />
        )}
        <select aria-label="Factory" value={factory || ALL} onChange={(e) => set("factory", e.target.value)}>
          <option value={ALL}>All factories</option>
          {factories.data?.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      {board ? (
        factories.isSuccess && <Board factory={factory} byStage={byStage} />
      ) : (
        <List filter={filter} factory={factory} search={search} />
      )}
    </div>
  );
}
