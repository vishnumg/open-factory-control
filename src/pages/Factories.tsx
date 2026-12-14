// The factories ofrd hosts, and one factory: its workers and what it is wired
// to. Automations and deliveries live on the Automations page.

import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { useClient } from "../connection";
import { isFinal, type AutomationView } from "../api/types";
import { Ago, Empty, ErrorText, money } from "../components/bits";
import { spentSince, spentToday } from "./Home";

const q = encodeURIComponent;
const DAY = 86_400_000;

const PROVIDER_NAMES: Record<string, string> = { slack: "Slack", github: "GitHub", webhook: "webhook" };

/** The integrations a factory's automations listen to, such as "Slack, GitHub". */
export function integrationNames(automations: AutomationView[]): string {
  const names = new Set<string>();
  for (const a of automations)
    for (const t of a.triggers) if (t.provider !== "schedule" && t.provider) names.add(PROVIDER_NAMES[t.provider] ?? t.provider);
  return [...names].join(", ");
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
  const reload = useMutation({
    mutationFn: (p: string) => client.addFactory(p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["factories"] }),
  });
  const automations = useQueries({
    queries: (factories.data ?? []).map((f) => ({
      queryKey: ["automations", f.name],
      queryFn: () => client.automations(f.name),
    })),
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
                <th>Status</th>
                <th>Workers</th>
                <th>Blueprint</th>
                <th>Automations</th>
                <th>Integrations</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {factories.data.map((f, i) => (
                <tr key={f.name}>
                  <td>
                    <Link to={`/factories/${q(f.name)}`} style={{ fontWeight: 600 }}>
                      {f.name}
                    </Link>
                    <div className="muted" style={{ fontSize: 12 }}>
                      <code>{f.path}</code>
                    </div>
                  </td>
                  <td>
                    <span className="badge state-succeeded">Valid</span>
                    <div className="muted" style={{ fontSize: 12 }}>
                      added <Ago time={f.addedAt} />
                    </div>
                  </td>
                  <td>{f.workers.length}</td>
                  <td>{f.hasBlueprint ? "Yes" : "None"}</td>
                  <td>
                    <Link to={`/automations?factory=${q(f.name)}`}>{automations[i]?.data?.length ?? "–"}</Link>
                  </td>
                  <td>
                    <Link to="/integrations">{integrationNames(automations[i]?.data ?? []) || "–"}</Link>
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
  const qc = useQueryClient();
  const factory = useQuery({ queryKey: ["factories", name], queryFn: () => client.factory(name) });
  const automations = useQuery({ queryKey: ["automations", name], queryFn: () => client.automations(name) });
  const deliveries = useQuery({ queryKey: ["deliveries", name], queryFn: () => client.deliveries(name, 50) });
  const tasks = useQuery({
    queryKey: ["tasks", "factory", name],
    queryFn: () => client.tasks({ factory: name, limit: 200 }),
    refetchInterval: 15_000,
  });
  const reload = useMutation({
    mutationFn: (p: string) => client.addFactory(p),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["factories"] }),
  });
  const f = factory.data;
  const rejected = deliveries.data?.filter((d) => d.outcome === "rejected").length ?? 0;
  const week = (tasks.data ?? []).filter((t) => Date.now() - Date.parse(t.createdAt) < 7 * DAY);
  const active = (tasks.data ?? []).filter((t) => !isFinal(t.state)).length;
  const integrations = integrationNames(automations.data ?? []);

  return (
    <div className="page">
      <ErrorText error={factory.error} />
      {f && (
        <>
          <div className="page-head">
            <div>
              <div className="hint">
                <Link to="/factories">Factories</Link> /
              </div>
              <h1>{f.name}</h1>
              {f.description && <p>{f.description}</p>}
              <p className="hint">
                <span className="badge state-succeeded">Valid</span> spec 0.1 · added from <code>{f.path}</code>{" "}
                <Ago time={f.addedAt} /> · {f.workers.length} workers
              </p>
            </div>
            <div className="row">
              <button type="button" className="secondary" disabled={reload.isPending} onClick={() => reload.mutate(f.path)}>
                {reload.isSuccess ? "Reloaded" : "Reload"}
              </button>
              <Link to={`/new?factory=${q(f.name)}`} className="new-link">
                New task here
              </Link>
            </div>
          </div>
          <ErrorText error={reload.error} />

          <div className="tiles">
            <div className="tile">
              <span className="key">Today</span>
              <span className="val">{money(spentToday(tasks.data ?? []))}</span>
            </div>
            <div className="tile">
              <span className="key">7 days</span>
              <span className="val">{money(spentSince(tasks.data ?? [], Date.now() - 7 * DAY))}</span>
            </div>
            <Link to={`/tasks?factory=${q(f.name)}&view=list`} className="tile">
              <span className="key">Tasks, 7 days</span>
              <span className="val">{week.length}</span>
              <span className="sub">{active} open now</span>
            </Link>
          </div>

          <h2 className="k">Blueprint</h2>
          {f.hasBlueprint ? (
            <p>
              Driven by {f.foreman}.{" "}
              <Link to={`/tasks?factory=${q(f.name)}`}>See where its tasks are on the board</Link>. The stage diagram shows
              here once ofrd serves the factory's configuration.
            </p>
          ) : (
            <p className="muted">None: the foreman, {f.foreman}, leads every task.</p>
          )}

          <div className="table-box">
            <table>
              <tbody>
                <tr>
                  <td>
                    <b>Automations</b> ·{" "}
                    {automations.data ? automations.data.length : "–"}
                    {rejected > 0 && <span className="error"> · {rejected} rejected deliveries recently</span>}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link to={`/automations?factory=${q(f.name)}`}>Open in Automations</Link>
                  </td>
                </tr>
                <tr>
                  <td>
                    <b>Integrations</b> · {integrations || "none"}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link to="/integrations">Open in Integrations</Link>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2 className="k">Workers</h2>
          <div className="table-box">
            <table>
              <tbody>
                {f.workers.map((w) => (
                  <tr key={w}>
                    <td>
                      <b>{w}</b> {w === f.foreman && <span className="badge">foreman</span>}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link to={`/new?factory=${q(f.name)}&worker=${q(w)}`}>Start a task</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Each worker's effective settings (harness, runner, secrets, repositories, network policy, MCP servers, and the
            file that set each) show here once ofrd serves the factory's configuration. Until then, run{" "}
            <code>ofr config</code> in the factory's directory.
          </p>
        </>
      )}
    </div>
  );
}
