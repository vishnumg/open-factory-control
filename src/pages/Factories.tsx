// The factories ofrd hosts, and one factory: its workers and links to the
// one home of everything else (tasks, automations). Factory files are edited
// on disk; Reload adds the same directory again, which re-reads them.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { useClient } from "../connection";
import type { FactoryView } from "../api/types";
import { Ago, Empty, ErrorText } from "../components/bits";

function Reload({ f }: { f: FactoryView }) {
  const client = useClient();
  const qc = useQueryClient();
  const reload = useMutation({
    mutationFn: () => client.addFactory(f.path),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["factories"] }),
  });
  return (
    <>
      <button
        type="button"
        className="secondary small"
        onClick={() => reload.mutate()}
        disabled={reload.isPending}
        title="Re-read the factory's files after you edit them"
      >
        {reload.isPending ? "Reloading…" : reload.isSuccess ? "Reloaded" : "Reload"}
      </button>
      <ErrorText error={reload.error} />
    </>
  );
}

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
      <div className="page-head">
        <div>
          <h1>Factories</h1>
          <p>The factories ofrd hosts. Edit a factory's files on disk, then Reload.</p>
        </div>
      </div>
      <ErrorText error={factories.error} />
      {factories.isSuccess && factories.data.length === 0 && <Empty>No factories yet. Add one below.</Empty>}
      {factories.data && factories.data.length > 0 && (
        <div className="card flush">
          <table>
            <thead>
              <tr>
                <th>Factory</th>
                <th>Workers</th>
                <th>Blueprint</th>
                <th>Added</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {factories.data.map((f) => (
                <tr key={f.name}>
                  <td>
                    <Link to={`/factories/${encodeURIComponent(f.name)}`}>
                      <b>{f.name}</b>
                    </Link>
                    {f.description && <div className="muted small">{f.description}</div>}
                    <div className="small">
                      <code>{f.path}</code>
                    </div>
                  </td>
                  <td>
                    {f.workers.length} · foreman {f.foreman}
                  </td>
                  <td>{f.hasBlueprint ? "yes" : "no"}</td>
                  <td className="muted">
                    <Ago time={f.addedAt} />
                  </td>
                  <td>
                    <Reload f={f} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="card">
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
        <p className="muted small">
          ofrd validates the factory when you add it, like <code>ofr validate</code>; problems show here.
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
  const active = useQuery({
    queryKey: ["tasks", "factory", name],
    queryFn: () => client.tasks({ factory: name, states: ["QUEUED", "INPROGRESS", "BLOCKED"], limit: 100 }),
    refetchInterval: 5000,
  });
  const f = factory.data;
  const q = encodeURIComponent(name);

  return (
    <div className="page">
      <ErrorText error={factory.error} />
      {f && (
        <>
          <div className="page-head">
            <div>
              <div className="crumb">
                <Link to="/factories">Factories</Link>
              </div>
              <h1>{f.name}</h1>
              {f.description && <p>{f.description}</p>}
              <p className="small">
                <code>{f.path}</code>
              </p>
            </div>
            <div className="row">
              <Reload f={f} />
              <Link to={`/new?factory=${q}`} className="button">
                New task
              </Link>
            </div>
          </div>

          <div className="card flush">
            <table>
              <tbody>
                <tr>
                  <td>Tasks</td>
                  <td>{active.data ? `${active.data.length} active` : ""}</td>
                  <td className="num">
                    <Link to={`/tasks?factory=${q}${f.hasBlueprint ? "&view=board" : ""}`}>
                      {f.hasBlueprint ? "Open the board" : "Open tasks"}
                    </Link>
                  </td>
                </tr>
                <tr>
                  <td>Automations</td>
                  <td>
                    {automations.data
                      ? `${automations.data.length} (${automations.data.filter((a) => !a.enabled).length} disabled)`
                      : ""}
                  </td>
                  <td className="num">
                    <Link to={`/automations?factory=${q}`}>Open automations</Link>
                  </td>
                </tr>
                <tr>
                  <td>Blueprint</td>
                  <td>{f.hasBlueprint ? "yes" : "no, the foreman leads every task"}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>

          <section className="stack" aria-labelledby="workers">
            <h2 id="workers" className="section-title">
              Workers
            </h2>
            <div className="card flush">
              <table>
                <tbody>
                  {f.workers.map((w) => (
                    <tr key={w}>
                      <td>
                        <b>{w}</b> {w === f.foreman && <span className="badge">foreman</span>}
                      </td>
                      <td className="num">
                        <Link to={`/new?factory=${q}&worker=${encodeURIComponent(w)}`}>Start a task</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              Each worker's effective settings (harness, runner, secrets, MCP servers and where each came from) will show
              here once ofrd serves them; until then, run <code>ofr config</code> in the factory's directory.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
