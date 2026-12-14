// The factories ofrd hosts, and one factory's automations and deliveries.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { useAnswerer, useClient } from "../connection";
import type { AutomationView } from "../api/types";
import { Ago, Empty, ErrorText, TaskLink, targetText } from "../components/bits";

export function Factories() {
  const client = useClient();
  const qc = useQueryClient();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const [path, setPath] = useState("");
  const add = useMutation({
    mutationFn: () => client.addFactory(path.trim()),
    onSuccess: () => {
      setPath("");
      return qc.invalidateQueries({ queryKey: ["factories"] });
    },
  });

  return (
    <div className="page">
      <h1>Factories</h1>
      <ErrorText error={factories.error} />
      {factories.isSuccess && factories.data.length === 0 && <Empty>No factories yet. Add one below.</Empty>}
      {factories.data?.map((f) => (
        <section key={f.name} className="card">
          <h3>
            <Link to={`/factories/${encodeURIComponent(f.name)}`}>{f.name}</Link>
          </h3>
          {f.description && <p>{f.description}</p>}
          <p className="muted">
            {f.workers.length} workers, foreman {f.foreman}, {f.hasBlueprint ? "has a blueprint" : "no blueprint"} ·{" "}
            <code>{f.path}</code>
          </p>
        </section>
      ))}
      <h2>Add a factory</h2>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim()) add.mutate();
        }}
      >
        <input
          aria-label="Factory directory"
          placeholder="/path/to/factory on ofrd's machine"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
        <button type="submit" disabled={add.isPending || !path.trim()}>
          Add
        </button>
      </form>
      <p className="muted">Adding a factory that is already there reloads it after you edit its files.</p>
      <ErrorText error={add.error} />
    </div>
  );
}

function Automation({ factory, a }: { factory: string; a: AutomationView }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const fire = useMutation({
    mutationFn: () => client.fire(factory, a.name, { by }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  return (
    <section className="card">
      <h3>
        {a.displayName ?? a.name} {!a.enabled && <span className="badge">disabled</span>}
      </h3>
      <p className="muted">
        <code>{a.name}</code> starts {targetText(a.target)}
      </p>
      <ul className="triggers">
        {a.triggers.map((t, i) => (
          <li key={i}>
            {t.provider} {t.event}
            {t.cron && (
              <>
                {" "}
                <code>{t.cron}</code>
              </>
            )}
            {t.nextFire && <> · next {new Date(t.nextFire).toLocaleString()}</>}
            {t.url ? (
              <>
                {" "}
                · <code className="copy">{t.url}</code>{" "}
                <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(t.url!)}>
                  copy
                </button>
              </>
            ) : (
              t.path && (
                <>
                  {" "}
                  · <code>{t.path}</code>
                </>
              )
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="secondary" onClick={() => fire.mutate()} disabled={fire.isPending}>
        Fire now
      </button>
      {fire.data && (
        <span className="muted">
          {" "}
          started <TaskLink id={fire.data.id} />
        </span>
      )}
      <ErrorText error={fire.error} />
    </section>
  );
}

export function Factory() {
  const { name = "" } = useParams();
  const client = useClient();
  const factory = useQuery({ queryKey: ["factories", name], queryFn: () => client.factory(name) });
  const automations = useQuery({ queryKey: ["automations", name], queryFn: () => client.automations(name) });
  const deliveries = useQuery({
    queryKey: ["deliveries", name],
    queryFn: () => client.deliveries(name, 50),
    refetchInterval: 10_000,
  });
  const f = factory.data;

  return (
    <div className="page">
      <ErrorText error={factory.error} />
      {f && (
        <>
          <h1>{f.name}</h1>
          {f.description && <p>{f.description}</p>}
          <p className="muted">
            <code>{f.path}</code> · <Link to={`/tasks?factory=${encodeURIComponent(f.name)}&show=all`}>tasks</Link> ·{" "}
            <Link to={`/new?factory=${encodeURIComponent(f.name)}`}>new task</Link>
          </p>
          <h2>Workers</h2>
          <p>
            {f.workers.map((w) => (
              <span key={w} className="chip">
                {w}
                {w === f.foreman && " (foreman)"}
              </span>
            ))}
          </p>
        </>
      )}
      <h2>Automations</h2>
      <ErrorText error={automations.error} />
      {automations.isSuccess && automations.data.length === 0 && <Empty>No automations.</Empty>}
      {automations.data?.map((a) => (
        <Automation key={a.name} factory={name} a={a} />
      ))}
      <h2>Recent deliveries</h2>
      <ErrorText error={deliveries.error} />
      {deliveries.isSuccess && deliveries.data.length === 0 && <Empty>No webhook deliveries yet.</Empty>}
      {deliveries.data && deliveries.data.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Received</th>
              <th>Source</th>
              <th>Event</th>
              <th>Outcome</th>
              <th>What happened</th>
            </tr>
          </thead>
          <tbody>
            {deliveries.data.map((d) => (
              <tr key={d.id}>
                <td>
                  <Ago time={d.receivedAt} />
                </td>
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
      )}
    </div>
  );
}
