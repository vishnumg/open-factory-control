// The factories ofrd hosts, and one factory: its workers and what it is wired
// to. Automations and deliveries live on the Automations page.

import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { useClient } from "../connection";
import { isFinal, type AutomationView, type RunSpecView } from "../api/types";
import { Ago, Empty, ErrorText, money } from "../components/bits";
import { Blueprint, type BlueprintDef } from "../components/Blueprint";
import { useConfig, useSecrets } from "../factoryData";
import { integrations as integrationsOf } from "../edit";
import { spentSince, spentToday } from "./Home";
import { FolderPicker } from "../components/FolderPicker";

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
  const [picking, setPicking] = useState(false);
  const add = useMutation({
    mutationFn: (path: string) => client.addFactory(path),
    onSuccess: () => {
      setPicking(false);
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
          <p>
            Factories are directories on ofrd's machine. Edit them here (each factory's Files, Automations and
            Integrations) or in your editor; after an edit in your editor, Reload.
          </p>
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

      <div className="grid2" style={{ marginTop: 24 }}>
      <NewFactory />
      <section className="card">
        <h2 style={{ margin: "0 0 10px", fontSize: 15 }}>Add an existing factory</h2>
        {picking ? (
          <FolderPicker
            pickLabel={(l) => (l.factory ? "Add this factory" : "No factory.yaml here")}
            canPick={(l) => l.factory && !add.isPending}
            onPick={(l) => add.mutate(l.path)}
            onCancel={() => setPicking(false)}
          />
        ) : (
          <button type="button" className="secondary" onClick={() => setPicking(true)}>
            Choose a folder…
          </button>
        )}
        <p className="hint" style={{ marginBottom: 0 }}>
          Browse folders on ofrd's machine; folders holding a factory.yaml are marked. Add checks the factory first; if
          ofrd refuses it, the problems show here.
        </p>
        <ErrorText error={add.error} />
      </section>
      </div>
    </div>
  );
}

/** The new factory's directory: a folder named after it inside `location`. */
export function newFactoryDir(location: string, name: string): string {
  return `${location.replace(/\/+$/, "")}/${name}`;
}

/** Name and location: ofrd writes the starter factory (`ofr init`'s files) into a new folder there and adds it. */
function NewFactory() {
  const client = useClient();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [location, setLocation] = useState<string>();
  const [picking, setPicking] = useState(false);
  const home = useQuery({ queryKey: ["folders", ""], queryFn: () => client.folders(), enabled: location === undefined });
  const where = location ?? home.data?.path;
  const dir = where && name.trim() ? newFactoryDir(where, name.trim()) : undefined;
  const create = useMutation({
    mutationFn: () => client.newFactory(dir!, name.trim()),
    onSuccess: async (f) => {
      await qc.invalidateQueries({ queryKey: ["factories"] });
      navigate(`/factories/${q(f.name)}`);
    },
  });
  return (
    <section className="card">
      <h2 style={{ margin: "0 0 10px", fontSize: 15 }}>New factory</h2>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (dir) create.mutate();
        }}
      >
        <label>
          Name
          <input placeholder="support" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="stack" style={{ gap: "0.3rem" }}>
          <span>Location on ofrd's machine</span>
          {picking ? (
            <FolderPicker
              start={where}
              pickLabel={() => "Create it here"}
              onPick={(l) => {
                setLocation(l.path);
                setPicking(false);
              }}
              onCancel={() => setPicking(false)}
            />
          ) : (
            <div className="row" style={{ alignItems: "center" }}>
              <code style={{ flex: 1, overflowWrap: "anywhere" }}>{where ?? "…"}</code>
              <button type="button" className="secondary" onClick={() => setPicking(true)}>
                Choose…
              </button>
            </div>
          )}
          <ErrorText error={home.error} />
        </div>
        <div>
          <button type="submit" disabled={create.isPending || !dir || picking}>
            Create
          </button>
        </div>
      </form>
      <p className="hint" style={{ marginBottom: 0 }}>
        {dir ? (
          <>
            ofrd creates <code>{dir}</code> with the starter factory
          </>
        ) : (
          "ofrd creates a folder named after the factory, with the starter factory"
        )}{" "}
        (a foreman, a worker, a runner and a small blueprint), and adds it. The folder must be empty or not exist yet.
      </p>
      <ErrorText error={create.error} />
    </section>
  );
}

/** One worker's effective settings, as `ofr config` resolves them. */
function settingsOf(spec: RunSpecView | undefined): { key: string; value: string; from?: string }[] {
  if (!spec) return [];
  const o = spec.origins ?? {};
  const repos = (spec.repositories ?? []).map((r) => `${r.owner}/${r.name}`);
  const net = spec.networkPolicy;
  return [
    { key: "Model", value: [spec.harness?.type, spec.harness?.model].filter(Boolean).join(" · ") || "default", from: o["harness.model"] ?? o["harness.type"] },
    { key: "Runner", value: spec.runner?.name ?? "ofrd's default image", from: o.runner },
    { key: "Secrets", value: (spec.secrets ?? []).join(", ") || "none", from: o.secrets },
    { key: "Repositories", value: repos.join(", ") || "none", from: o["repositories.0"] },
    {
      key: "Network",
      value: net ? `allow ${(net.allowedHosts ?? []).join(", ") || "nothing"}${net.deniedHosts?.length ? `; deny ${net.deniedHosts.join(", ")}` : ""}` : "open",
      from: o.networkPolicy,
    },
    { key: "MCP servers", value: Object.keys(spec.mcpServers ?? {}).join(", ") || "none", from: o.mcpServers },
    { key: "Skills", value: (spec.skills ?? []).join(", ") || "none" },
  ];
}

function RemoveFactory({ name }: { name: string }) {
  const client = useClient();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => client.removeFactory(name),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["factories"] });
      navigate("/factories");
    },
  });
  return (
    <section className="card" style={{ marginTop: 24 }}>
      <h2 style={{ margin: "0 0 6px", fontSize: 15 }}>Remove factory</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        ofrd stops hosting it: no new tasks, schedules or webhooks. Its files and past tasks stay. Refused while any of its
        tasks is open.
      </p>
      {asking ? (
        <div className="row">
          <button type="button" className="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
            Remove {name}
          </button>
          <button type="button" className="secondary" onClick={() => setAsking(false)}>
            Keep it
          </button>
        </div>
      ) : (
        <button type="button" className="secondary" onClick={() => setAsking(true)}>
          Remove…
        </button>
      )}
      <ErrorText error={remove.error} />
    </section>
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
  const config = useConfig(name);
  const secrets = useSecrets(name);
  const missing = (secrets.data ?? []).filter((x) => !x.set).length;
  const declared = integrationsOf(config.data?.manifest);
  const integrations = [...new Set([...declared.map((d) => PROVIDER_NAMES[d] ?? d), ...integrationNames(automations.data ?? []).split(", ").filter(Boolean)])].join(", ");
  const blueprint = config.data?.manifest.blueprint as BlueprintDef | undefined;
  const [openWorker, setOpenWorker] = useState<string>();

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
              <Link to={`/factories/${q(f.name)}/files`} className="new-link secondary-link">
                Files
              </Link>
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
          <ErrorText error={config.error} />
          {f.hasBlueprint ? (
            <>
              {blueprint && <Blueprint def={blueprint} />}
              <p className="hint">
                <Link to={`/tasks?factory=${q(f.name)}`}>See where its tasks are on the board</Link> ·{" "}
                <Link to={`/factories/${q(f.name)}/files?path=factory.yaml`}>Edit in factory.yaml</Link>
              </p>
            </>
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
                <tr>
                  <td>
                    <b>Secrets</b> · {secrets.data ? `${secrets.data.length} declared` : "–"}
                    {missing > 0 && <span className="error"> · {missing} missing in ofrd</span>}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <Link to={`/secrets?factory=${q(f.name)}`}>Open in Secrets</Link>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2 className="k">Workers</h2>
          <div className="table-box">
            <table>
              <tbody>
                {f.workers.map((w) => {
                  const spec = config.data?.resolved.workers[w];
                  const open = openWorker === w;
                  return (
                    <tr key={w}>
                      <td>
                        <button type="button" className="link" aria-expanded={open} onClick={() => setOpenWorker(open ? undefined : w)}>
                          <b>{w}</b>
                        </button>{" "}
                        {w === f.foreman && <span className="badge">foreman</span>}
                        <span className="muted" style={{ fontSize: 12 }}>
                          {" "}
                          {[spec?.harness?.model, spec?.runner?.name].filter(Boolean).join(" · ")}
                        </span>
                        {open && (
                          <dl className="facts" style={{ marginTop: 8 }}>
                            {settingsOf(spec).map((row) => (
                              <div key={row.key} style={{ display: "contents" }}>
                                <dt>{row.key}</dt>
                                <dd>
                                  {row.value}
                                  {row.from && (
                                    <span className="muted" style={{ fontSize: 12 }}>
                                      {" "}
                                      from <code>{row.from}</code>
                                    </span>
                                  )}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </td>
                      <td style={{ textAlign: "right", verticalAlign: "top" }}>
                        <Link to={`/factories/${q(f.name)}/files?path=${q(spec?.origins?.worker ?? `workers/${w}/worker.md`)}`}>Edit</Link>
                        {" · "}
                        <Link to={`/new?factory=${q(f.name)}&worker=${q(w)}`}>Start a task</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Open a worker for its effective settings and the file that set each. To add one, create{" "}
            <code>workers/&lt;name&gt;/worker.md</code> in <Link to={`/factories/${q(f.name)}/files`}>Files</Link>.
          </p>
          <RemoveFactory name={f.name} />
        </>
      )}
    </div>
  );
}
