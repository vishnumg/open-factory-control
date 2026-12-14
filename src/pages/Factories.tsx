// The factories ofrd hosts, and one factory: its workers and what it is wired
// to. Automations and deliveries live on the Automations page.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { useClient } from "../connection";
import { Ago, Empty, ErrorText } from "../components/bits";

const q = encodeURIComponent;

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
  const reload = useMutation({
    mutationFn: (p: string) => client.addFactory(p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["factories"] }),
  });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Factories</h1>
          <p>Factories are directories you edit. ofrd keeps a copy from when you add them; reload after you change the files.</p>
        </div>
      </div>
      <ErrorText error={factories.error} />
      {factories.isSuccess && factories.data.length === 0 && <Empty>No factories yet. Add one below.</Empty>}
      {factories.data && factories.data.length > 0 && (
        <div className="table-box">
          <table>
            <thead>
              <tr>
                <th>Factory</th>
                <th>Workers</th>
                <th>Blueprint</th>
                <th>Added</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {factories.data.map((f) => (
                <tr key={f.name}>
                  <td>
                    <Link to={`/factories/${q(f.name)}`} style={{ fontWeight: 600 }}>
                      {f.name}
                    </Link>
                    <div className="muted" style={{ fontSize: 12 }}>
                      <code>{f.path}</code>
                    </div>
                  </td>
                  <td>{f.workers.length}</td>
                  <td>{f.hasBlueprint ? "Yes" : "None"}</td>
                  <td>
                    <Ago time={f.addedAt} />
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className="secondary" disabled={reload.isPending} onClick={() => reload.mutate(f.path)}>
                      Reload
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorText error={reload.error} />

      <section className="card" style={{ marginTop: 24 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 15 }}>Add a factory</h2>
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
        <p className="hint" style={{ marginBottom: 0 }}>
          Add checks the factory first; if ofrd refuses it, the problems show here. New here? <code>ofr init</code> writes a
          starter factory.
        </p>
        <ErrorText error={add.error} />
      </section>
    </div>
  );
}

export function Factory() {
  const { name = "" } = useParams();
  const client = useClient();
  const factory = useQuery({ queryKey: ["factories", name], queryFn: () => client.factory(name) });
  const automations = useQuery({ queryKey: ["automations", name], queryFn: () => client.automations(name) });
  const deliveries = useQuery({ queryKey: ["deliveries", name], queryFn: () => client.deliveries(name, 50) });
  const f = factory.data;
  const rejected = deliveries.data?.filter((d) => d.outcome === "rejected").length ?? 0;

  return (
    <div className="page">
      <ErrorText error={factory.error} />
      {f && (
        <>
          <div className="page-head">
            <div>
              <h1>{f.name}</h1>
              {f.description && <p>{f.description}</p>}
            </div>
            <Link to={`/new?factory=${q(f.name)}`} className="new-link">
              New task here
            </Link>
          </div>
          <dl className="facts">
            <dt>Path</dt>
            <dd>
              <code>{f.path}</code>
            </dd>
            <dt>Foreman</dt>
            <dd>{f.foreman}</dd>
            <dt>Blueprint</dt>
            <dd>
              {f.hasBlueprint ? (
                <Link to={`/tasks?factory=${q(f.name)}`}>Yes: see its stages on the task board</Link>
              ) : (
                "None"
              )}
            </dd>
            <dt>Added</dt>
            <dd>
              <Ago time={f.addedAt} />
            </dd>
            <dt>Tasks</dt>
            <dd>
              <Link to={`/tasks?factory=${q(f.name)}&view=list&show=all`}>All of this factory's tasks</Link>
            </dd>
          </dl>

          <h2 className="k">Workers</h2>
          <p>
            {f.workers.map((w) => (
              <span key={w} className="chip">
                {w}
                {w === f.foreman && " (foreman)"}
              </span>
            ))}
          </p>

          <h2 className="k">Automations</h2>
          <ErrorText error={automations.error} />
          {automations.data && (
            <p>
              {automations.data.length} {automations.data.length === 1 ? "automation" : "automations"}
              {rejected > 0 && <span className="error"> · {rejected} rejected deliveries recently</span>} ·{" "}
              <Link to={`/automations?factory=${q(f.name)}`}>Manage in Automations</Link>
            </p>
          )}
        </>
      )}
    </div>
  );
}
