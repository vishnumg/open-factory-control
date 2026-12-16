// Evaluation: each scorer's pass rate, recent verdicts with failing ones
// first, and each benchmark suite with its latest comparison and a Run
// button. A benchmark run has its own page with the full comparison.

import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { useClient } from "../connection";
import type { BenchmarkRunView, ScoreView, TaskView } from "../api/types";
import { Ago, Empty, ErrorText, StateBadge, money, shortId, title } from "../components/bits";
import {
  configurationText,
  failingFirst,
  highlights,
  scorerTarget,
  stats,
  suiteTarget,
  unitText,
  useDefinitions,
  verdict,
  type SuiteDef,
} from "../evaluation";

const DAY = 86_400_000;

/** One line per configuration: "opus 10/12 at $14.20". */
export function resultText(run: BenchmarkRunView): string {
  if (!run.summary.length) return "";
  return run.summary
    .map((s) => `${s.configuration} ${s.judged ? `${s.correct}/${s.judged}` : "-"} at ${money(s.totalCostUsd)}`)
    .join(" · ");
}

export function Evaluation() {
  const client = useClient();
  const [days, setDays] = useState(7);
  const [failingOnly, setFailingOnly] = useState(false);
  const [more, setMore] = useState(false);
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const names = (factories.data ?? []).map((f) => f.name);
  const defs = useDefinitions(names);
  const scores = useQueries({
    queries: names.map((n) => ({
      queryKey: ["scores", n],
      queryFn: () => client.factoryScores(n, { limit: 500 }),
      refetchInterval: 10_000,
    })),
  });
  const tasks = useQuery({ queryKey: ["tasks", "evaluation"], queryFn: () => client.tasks({ limit: 500 }) });
  const runs = useQuery({
    queryKey: ["benchmarks"],
    queryFn: () => client.benchmarkRuns(undefined, 100),
    refetchInterval: (q) => (q.state.data?.some((r) => r.state === "QUEUED" || r.state === "INPROGRESS") ? 2000 : 15_000),
  });

  const since = Date.now() - days * DAY;
  const all: ScoreView[] = scores.flatMap((q) => q.data ?? []);
  const byTask = new Map<string, TaskView>((tasks.data ?? []).map((t) => [t.id, t]));
  const scorers = defs.data?.scorers ?? [];
  const suites = defs.data?.suites ?? [];
  // Built-in correctness verdicts belong to benchmarks, not to a scorer card.
  const recent = failingFirst(
    all.filter((s) => Date.parse(s.createdAt) >= since && (!failingOnly || (s.status === "done" && s.passed === false))),
  );
  const shown = recent.slice(0, more ? 200 : 15);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Evaluation</h1>
          <p>
            Scorers judge finished runs, stage visits and tasks; benchmarks run the same tasks under different settings
            and compare them. Judges are runs, so their cost shows like any other.
          </p>
        </div>
        <label className="muted" style={{ fontSize: 13 }}>
          Range{" "}
          <select aria-label="Range" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </label>
      </div>
      <ErrorText error={factories.error ?? defs.error} />

      <section>
        <h2 className="section-title">Scorers</h2>
        {defs.isLoading ? (
          <p className="muted">Loading…</p>
        ) : scorers.length === 0 ? (
          <Empty>
            No factory has scorers. A scorer is a rubric in <code>scorers/&lt;name&gt;/scorer.md</code> that judges a
            worker's runs, a stage or whole tasks.
          </Empty>
        ) : (
          <div className="tiles three">
            {scorers.map((d) => {
              const mine = all.filter((s) => s.factory === d.factory && s.scorer === d.name);
              const st = stats(mine, since);
              const unit = d.task ? "tasks" : d.stages.length && !d.workers.length ? "visits" : "runs";
              return (
                <div key={`${d.factory}/${d.slug}`} className="tile" data-testid="scorer-tile">
                  <span className="card-title">{d.name}</span>
                  <span className="sub">
                    {d.factory} · {scorerTarget(d)}
                    {d.samplingRate < 100 && ` · ${d.samplingRate}% sampled`}
                  </span>
                  <span className={st.done && st.passed < st.done ? "val need" : "val"}>
                    {st.done ? `${Math.round((st.passed / st.done) * 100)}%` : "-"}
                  </span>
                  <span className="sub">
                    {st.done ? `${st.passed} of ${st.done} ${unit} passed` : `no verdicts in ${days} days`}
                    {st.errors > 0 && ` · ${st.errors} errors`}
                    {st.pending > 0 && ` · ${st.pending} judging`}
                    {st.cost > 0 && ` · ${money(st.cost)}`}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <div className="head-row">
          <h2 className="section-title">Recent scores</h2>
          <label className="inline muted" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={failingOnly} onChange={(e) => setFailingOnly(e.target.checked)} /> Failing only
          </label>
        </div>
        {recent.length === 0 ? (
          <Empty>{failingOnly ? `No failing verdicts in ${days} days.` : `No scores in ${days} days.`}</Empty>
        ) : (
          <div className="table-box">
            <table>
              <thead>
                <tr>
                  <th>Judged</th>
                  <th>Scorer</th>
                  <th>Score</th>
                  <th>Reason</th>
                  <th>When</th>
                  <th style={{ textAlign: "right" }}>Judge cost</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const t = byTask.get(s.task);
                  const v = verdict(s);
                  return (
                    <tr key={`${s.task}/${s.scorer}/${JSON.stringify(s.unit)}`}>
                      <td>
                        {unitText(s, t?.runs)} ·{" "}
                        <Link to={`/tasks/${s.task}`}>{t ? title(t, 60) : <code>{shortId(s.task)}</code>}</Link>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {s.factory}
                          {t?.trial && ` · benchmark ${t.trial.suite}, ${t.trial.configuration}`}
                        </div>
                      </td>
                      <td>{s.scorer}</td>
                      <td>
                        <span className={`badge ${v.cls}`}>{v.text}</span>
                      </td>
                      <td className="reason-cell">{s.status === "error" ? s.error : s.reasoning}</td>
                      <td className="muted">
                        <Ago time={s.createdAt} />
                      </td>
                      <td style={{ textAlign: "right" }}>{money(s.costUsd)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {recent.length > shown.length && (
          <button type="button" className="secondary" style={{ marginTop: 8 }} onClick={() => setMore(true)}>
            Show all {Math.min(recent.length, 200)}
          </button>
        )}
      </section>

      <section>
        <h2 className="section-title">Benchmarks</h2>
        {defs.isLoading ? null : suites.length === 0 ? (
          <Empty>
            No factory has benchmark suites. A suite is <code>benchmarks/&lt;name&gt;/suite.yaml</code> with tasks and
            the configurations to compare.
          </Empty>
        ) : (
          <div className="table-box">
            <table>
              <thead>
                <tr>
                  <th>Benchmark</th>
                  <th>Factory</th>
                  <th>Configurations</th>
                  <th>Tasks</th>
                  <th>Latest result</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {suites.map((s) => (
                  <SuiteRow
                    key={`${s.factory}/${s.slug}`}
                    suite={s}
                    latest={runs.data?.find((r) => r.factory === s.factory && r.suiteSlug === s.slug)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">
          Trials do real work: their agents have the same tools, secrets and network as any task, and whatever they push
          or post happens for real.
        </p>
      </section>

      {(runs.data?.length ?? 0) > 0 && (
        <section>
          <h2 className="section-title">Benchmark runs</h2>
          <div className="table-box">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Benchmark</th>
                  <th>State</th>
                  <th>Trials</th>
                  <th>Result</th>
                  <th>Started</th>
                </tr>
              </thead>
              <tbody>
                {runs.data!.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={`/evaluation/benchmarks/${r.id}`}>
                        <code>{shortId(r.id)}</code>
                      </Link>
                    </td>
                    <td>
                      {r.suite} <span className="muted">· {r.factory}</span>
                    </td>
                    <td>
                      <StateBadge state={r.state} />
                    </td>
                    <td>
                      {r.trials.filter((t) => t.state !== "QUEUED" && t.state !== "INPROGRESS").length}/{r.trials.length}
                    </td>
                    <td>{resultText(r)}</td>
                    <td className="muted">
                      <Ago time={r.createdAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function SuiteRow({ suite, latest }: { suite: SuiteDef; latest?: BenchmarkRunView }) {
  const client = useClient();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const start = useMutation({
    mutationFn: () => client.startBenchmark(suite.factory, suite.slug),
    onSuccess: (run) => {
      qc.invalidateQueries({ queryKey: ["benchmarks"] });
      navigate(`/evaluation/benchmarks/${run.id}`);
    },
  });
  const going = latest && (latest.state === "QUEUED" || latest.state === "INPROGRESS");
  return (
    <tr>
      <td>
        <b>{suite.name}</b>
        <div className="muted" style={{ fontSize: 12 }}>
          {suiteTarget(suite.target)}
        </div>
      </td>
      <td>{suite.factory}</td>
      <td>
        {suite.configurations.length === 0 ? (
          <span className="muted">the factory as it is</span>
        ) : (
          suite.configurations.map((c) => (
            <div key={c.name}>
              <b>{c.name}</b> <span className="muted">{configurationText(c)}</span>
            </div>
          ))
        )}
      </td>
      <td>{suite.tasks.length}</td>
      <td>
        {latest ? (
          <Link to={`/evaluation/benchmarks/${latest.id}`}>
            {going ? `Running, ${latest.trials.filter((t) => t.state !== "QUEUED" && t.state !== "INPROGRESS").length}/${latest.trials.length} trials` : resultText(latest) || latest.state}
          </Link>
        ) : (
          <span className="muted">Never run</span>
        )}
        {latest && !going && (
          <div className="muted" style={{ fontSize: 12 }}>
            {highlights(latest.summary)
              .map((h) => `${h.label.toLowerCase()} ${h.who}`)
              .join(" · ")}
            {highlights(latest.summary).length > 0 && " · "}
            <Ago time={latest.createdAt} />
          </div>
        )}
      </td>
      <td>
        <button type="button" className="secondary" onClick={() => start.mutate()} disabled={start.isPending}>
          {latest ? "Run again" : "Run"}
        </button>
        <ErrorText error={start.error} />
      </td>
    </tr>
  );
}
