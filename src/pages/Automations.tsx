// Automations across factories: what starts tasks on its own, a way to fire
// one by hand, and the webhook deliveries ofrd received. The one home for both.

import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useAnswerer, useClient } from "../connection";
import type { AutomationView, TriggerSummary } from "../api/types";
import { Ago, Empty, ErrorText, TaskLink, targetText } from "../components/bits";

function when(t: TriggerSummary): string {
  if (t.cron) return `schedule ${t.cron}`;
  return [t.provider, t.event].filter(Boolean).join(" ");
}

function TriggerCell({ t }: { t: TriggerSummary }) {
  return (
    <div>
      {when(t)}
      {t.nextFire && (
        <div className="muted small">next {new Date(t.nextFire).toLocaleString()}</div>
      )}
      {t.url ? (
        <div className="small">
          <code className="copy">{t.url}</code>{" "}
          <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(t.url!)}>
            copy
          </button>
        </div>
      ) : (
        t.path && (
          <div className="small">
            <code>{t.path}</code>
          </div>
        )
      )}
    </div>
  );
}

function Fire({ factory, a }: { factory: string; a: AutomationView }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const fire = useMutation({
    mutationFn: () => client.fire(factory, a.name, { by }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  return (
    <>
      <button type="button" className="secondary small" onClick={() => fire.mutate()} disabled={fire.isPending}>
        Fire now
      </button>
      {fire.data && (
        <div className="small">
          started <TaskLink id={fire.data.id} />
        </div>
      )}
      <ErrorText error={fire.error} />
    </>
  );
}

export function Automations() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const only = params.get("factory") ?? "";
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const names = (factories.data ?? []).map((f) => f.name).filter((n) => !only || n === only);
  const automations = useQueries({
    queries: names.map((f) => ({ queryKey: ["automations", f], queryFn: () => client.automations(f) })),
  });
  const deliveries = useQueries({
    queries: names.map((f) => ({
      queryKey: ["deliveries", f],
      queryFn: () => client.deliveries(f, 50),
      refetchInterval: 10_000,
    })),
  });
  const [showAll, setShowAll] = useState(false);

  const rows = names.flatMap((f, i) => (automations[i]?.data ?? []).map((a) => ({ factory: f, a })));
  const allDeliveries = deliveries
    .flatMap((d) => d.data ?? [])
    .sort((x, y) => Date.parse(y.receivedAt) - Date.parse(x.receivedAt));
  const shown = showAll ? allDeliveries : allDeliveries.slice(0, 20);
  const loaded = automations.every((q) => q.isSuccess);
  const rejected = allDeliveries.filter((d) => d.outcome === "rejected").length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Automations</h1>
          <p>What starts tasks on its own, and the webhook deliveries ofrd received. Automations live in each factory's files.</p>
        </div>
        <select
          aria-label="Factory"
          value={only}
          onChange={(e) => {
            const next = new URLSearchParams(params);
            if (e.target.value) next.set("factory", e.target.value);
            else next.delete("factory");
            setParams(next);
          }}
        >
          <option value="">All factories</option>
          {factories.data?.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

      <div className="tiles">
        <div className="tile">
          <div className="k">Automations</div>
          <div className="v">{rows.length}</div>
          <div className="k">{rows.filter((r) => !r.a.enabled).length} disabled</div>
        </div>
        <div className="tile">
          <div className="k">Deliveries kept</div>
          <div className="v">{allDeliveries.length}</div>
          <div className="k">last 50 per factory</div>
        </div>
        <div className="tile">
          <div className="k">Tasks started</div>
          <div className="v blue">{allDeliveries.reduce((n, d) => n + (d.started?.length ?? 0), 0)}</div>
          <div className="k">by those deliveries</div>
        </div>
        <div className="tile">
          <div className="k">Refused</div>
          <div className={rejected ? "v amber" : "v"}>{rejected}</div>
          <div className="k">bad signature, size or payload</div>
        </div>
      </div>

      <ErrorText error={factories.error ?? automations.find((q) => q.error)?.error} />
      {loaded && rows.length === 0 && <Empty>No automations. Add them under automations/ in a factory.</Empty>}
      {rows.length > 0 && (
        <div className="card flush">
          <table>
            <thead>
              <tr>
                <th>Automation</th>
                <th>Factory</th>
                <th>Starts</th>
                <th>When</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ factory, a }) => (
                <tr key={`${factory}/${a.name}`}>
                  <td>
                    <b>{a.displayName ?? a.name}</b> {!a.enabled && <span className="badge">disabled</span>}
                    <div className="muted small">
                      <code>{a.name}</code>
                    </div>
                  </td>
                  <td>
                    <Link to={`/factories/${encodeURIComponent(factory)}`}>{factory}</Link>
                  </td>
                  <td>{targetText(a.target)}</td>
                  <td>
                    {a.triggers.map((t, i) => (
                      <TriggerCell key={i} t={t} />
                    ))}
                  </td>
                  <td>
                    <Fire factory={factory} a={a} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="stack" aria-labelledby="deliveries">
        <h2 id="deliveries" className="section-title">
          Deliveries
        </h2>
        <ErrorText error={deliveries.find((q) => q.error)?.error} />
        {deliveries.every((q) => q.isSuccess) && allDeliveries.length === 0 && <Empty>No webhook deliveries yet.</Empty>}
        {shown.length > 0 && (
          <div className="card flush">
            <table>
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Factory</th>
                  <th>Source</th>
                  <th>Event</th>
                  <th>Outcome</th>
                  <th>What happened</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Ago time={d.receivedAt} />
                    </td>
                    <td>{d.factory}</td>
                    <td>{d.source}</td>
                    <td>{[d.provider, d.event].filter(Boolean).join(" ") || "-"}</td>
                    <td>
                      <span className={`badge outcome-${d.outcome}`}>{d.outcome}</span> {d.status}
                    </td>
                    <td>
                      {d.started?.map((s) => (
                        <span key={s.task}>
                          started <TaskLink id={s.task} /> for {s.automation}{" "}
                        </span>
                      ))}
                      {d.note}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {allDeliveries.length > shown.length && (
          <button type="button" className="secondary" onClick={() => setShowAll(true)}>
            Show all {allDeliveries.length}
          </button>
        )}
      </section>
    </div>
  );
}
