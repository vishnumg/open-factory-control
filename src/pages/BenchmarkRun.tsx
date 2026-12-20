// One benchmark run: the comparison, one row per configuration, what stands
// out, what is missing, and every trial with its task.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { useClient } from "../connection";
import { isFinal } from "../api/types";
import { Ago, ErrorText, StateBadge, money, shortId } from "../components/bits";
import { duration, highlights, rate, suiteTarget, warnings } from "../evaluation";

export function BenchmarkRun() {
  const { id = "" } = useParams();
  const client = useClient();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const run = useQuery({
    queryKey: ["benchmarks", id],
    queryFn: () => client.benchmarkRun(id),
    refetchInterval: (q) => (q.state.data && isFinal(q.state.data.state) ? false : 2000),
  });
  const cancel = useMutation({
    mutationFn: () => client.cancelBenchmark(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["benchmarks"] }),
  });
  const again = useMutation({
    mutationFn: () => {
      const r = run.data!;
      return client.startBenchmark(r.factory, r.suiteSlug, { parallel: r.parallel });
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["benchmarks"] });
      navigate(`/evaluation/benchmarks/${r.id}`);
    },
  });

  if (run.error) return <ErrorText error={run.error} />;
  const r = run.data;
  if (!r) return <p className="muted">Loading…</p>;
  const ended = isFinal(r.state);
  const scorers = [...new Set(r.summary.flatMap((s) => s.scorers.map((a) => a.scorer)))];
  const done = r.trials.filter((t) => t.task && t.state !== "QUEUED" && t.state !== "INPROGRESS").length;

  return (
    <div className="page">
      <div className="hint">
        <Link to="/evaluation">Evaluation</Link> · {r.factory}
      </div>
      <div className="page-head">
        <div>
          <h1>{r.suite}</h1>
          <p>
            {suiteTarget(r.target)} · {r.trials.length} trials, {r.parallel} at a time · started{" "}
            <Ago time={r.createdAt} /> · <code>{shortId(r.id)}</code>
          </p>
        </div>
        <div className="actions">
          <StateBadge state={r.state} />
          {ended ? (
            <button type="button" onClick={() => again.mutate()} disabled={again.isPending}>
              Run again
            </button>
          ) : (
            <button type="button" className="secondary" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
              Cancel run
            </button>
          )}
        </div>
      </div>
      <ErrorText error={cancel.error ?? again.error} />
      {!ended && (
        <p className="muted">
          {done} of {r.trials.length} trials done. Each trial is a task; open one to follow it.
        </p>
      )}

      <div className="table-box">
        <table aria-label="Comparison">
          <thead>
            <tr>
              <th>Configuration</th>
              <th>Trials</th>
              <th>Correct</th>
              {scorers.map((s) => (
                <th key={s}>{s}</th>
              ))}
              <th>Avg cost</th>
              <th>Avg time</th>
              <th>Total cost</th>
            </tr>
          </thead>
          <tbody>
            {r.summary.map((s) => (
              <tr key={s.configuration}>
                <td>
                  <b>{s.configuration}</b>
                </td>
                <td>{s.finished === s.trials ? s.trials : `${s.finished}/${s.trials}`}</td>
                <td>{s.judged ? `${s.correct}/${s.judged} (${Math.round(rate(s) * 100)}%)` : "-"}</td>
                {scorers.map((n) => {
                  const a = s.scorers.find((x) => x.scorer === n);
                  return <td key={n}>{a ? a.average.toFixed(2) : "-"}</td>;
                })}
                <td>{s.avgCostUsd !== undefined ? money(s.avgCostUsd) : "-"}</td>
                <td>{s.avgDurationMs !== undefined ? duration(s.avgDurationMs) : "-"}</td>
                <td>{money(s.totalCostUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {highlights(r.summary).length > 0 && (
        <div className="tiles three" style={{ marginTop: 12 }}>
          {highlights(r.summary).map((h) => (
            <div key={h.label} className="tile">
              <span className="key">{h.label}</span>
              <span className="card-title">{h.who}</span>
              <span className="sub">{h.value}</span>
            </div>
          ))}
        </div>
      )}
      {warnings(r.summary, ended).map((w) => (
        <p key={w} className="note">
          {w}
        </p>
      ))}
      <p className="hint">
        Averages use finished trials only, and average cost and time only trials that succeeded; a missing score is not a zero; total cost includes failed trials and judging.
      </p>

      <h2 className="section-title">Trials</h2>
      <div className="table-box">
        <table aria-label="Trials">
          <thead>
            <tr>
              <th>Task</th>
              <th>Configuration</th>
              <th>State</th>
              <th>Correct</th>
              <th>Cost</th>
              <th>Judging</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {r.trials.map((t) => {
              const why = t.scores?.find((s) => s.scorer === "correctness");
              return (
                <tr key={`${t.taskSlug}/${t.configuration}`}>
                  <td>
                    {t.task ? <Link to={`/tasks/${t.task}`}>{t.title}</Link> : t.title}
                    <div className="muted" style={{ fontSize: 12 }}>
                      {t.taskSlug}
                    </div>
                  </td>
                  <td>{t.configuration}</td>
                  <td>
                    <StateBadge state={t.state} />
                  </td>
                  <td title={why?.reasoning ?? why?.error}>
                    {t.correct === true ? (
                      <span className="badge state-succeeded">pass</span>
                    ) : t.correct === false ? (
                      <span className="badge state-failed">fail</span>
                    ) : why?.status === "error" ? (
                      <span className="badge">error</span>
                    ) : why?.status === "pending" ? (
                      <span className="badge state-inprogress">judging</span>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td>{money(t.costUsd) || "-"}</td>
                  <td>{money(t.judgeCostUsd) || "-"}</td>
                  <td>{t.durationMs !== undefined ? duration(t.durationMs) : "-"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
