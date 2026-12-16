// Where work comes in: Slack, GitHub and custom webhooks, per factory, with
// the full address to paste in the sender (or what stops senders reaching
// it), the secrets with fields to set them, and the last delivery. Slack has
// its own setup page; a custom webhook is webhooks/<name>.yaml. Automations
// decide what each event starts.

import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { useClient } from "../connection";
import type { AutomationView, DeliveryView, FactoryConfig, SecretStatus } from "../api/types";
import { Ago, Empty, ErrorText } from "../components/bits";
import { useChange } from "../factoryData";
import { SecretField, SecretState } from "../components/SecretField";
import { Address, IngressHelp } from "../components/Reachable";
import { useSystem } from "../setup";
import { isUrlCheck } from "./SlackSetup";
import {
  GITHUB_SECRET,
  SIGNATURE_SCHEMES,
  SLACK_SECRETS,
  declareSecrets,
  emptyWebhook,
  integrations as integrationsOf,
  readWebhook,
  removeIntegration,
  webhookPath,
  webhookProblems,
  writeWebhook,
  type AuthMode,
  type WebhookForm,
} from "../edit";

export interface Endpoint {
  /** `integrations/slack`, `forges/github` or `webhooks/<name>`, as deliveries name it. */
  source: string;
  factory: string;
  events: string[];
  automations: string[];
  path?: string;
  url?: string;
  last?: DeliveryView;
}

export interface Integration {
  key: "slack" | "github" | "webhooks";
  name: string;
  about: string;
  endpoints: Endpoint[];
}

const KINDS: Omit<Integration, "endpoints">[] = [
  { key: "slack", name: "Slack", about: "Mentions start tasks; replies in the thread answer gates." },
  { key: "github", name: "GitHub", about: "Events such as issues and pull requests start tasks." },
  { key: "webhooks", name: "Custom webhooks", about: "Any system that can POST: CI, monitoring, forms." },
];

/** `/hooks/<factory>/webhooks/ci` → `webhooks/ci`. */
export function sourceOf(path: string): string {
  return path.split("/").filter(Boolean).slice(2).join("/");
}

function kindOf(source: string): Integration["key"] | undefined {
  if (source.startsWith("integrations/slack")) return "slack";
  if (source.startsWith("forges/github")) return "github";
  if (source.startsWith("webhooks/")) return "webhooks";
  return undefined;
}

/** Group factories' event triggers by where they come from. Schedules are left out. */
export function integrationsFrom(
  factories: { name: string; automations: AutomationView[]; deliveries: DeliveryView[] }[],
): Integration[] {
  const out = KINDS.map((k) => ({ ...k, endpoints: [] as Endpoint[] }));
  for (const f of factories) {
    const bySource = new Map<string, Endpoint>();
    for (const a of f.automations) {
      for (const t of a.triggers) {
        if (!t.path) continue;
        const source = sourceOf(t.path);
        const e = bySource.get(source) ?? { source, factory: f.name, events: [], automations: [], path: t.path, url: t.url };
        if (t.event && !e.events.includes(t.event)) e.events.push(t.event);
        if (!e.automations.includes(a.name)) e.automations.push(a.name);
        bySource.set(source, e);
      }
    }
    for (const e of bySource.values()) {
      e.last = f.deliveries.find((d) => d.source === e.source);
      out.find((k) => k.key === kindOf(e.source))?.endpoints.push(e);
    }
  }
  return out;
}


const q = encodeURIComponent;

/** Per factory, everything the page reads. */
interface FactoryData {
  name: string;
  automations: AutomationView[];
  deliveries: DeliveryView[];
  config?: FactoryConfig;
  secrets: SecretStatus[];
  webhooks: { name: string; sha256: string }[];
}

function SecretBadges({ names, secrets }: { names: string[]; secrets: SecretStatus[] }) {
  return (
    <>
      {names.map((n) => (
        <div key={n} style={{ fontSize: 12 }}>
          <code>{n}</code> <SecretState s={secrets.find((s) => s.name === n)} />
        </div>
      ))}
    </>
  );
}

function Last({ d }: { d?: DeliveryView }) {
  return d ? (
    <>
      <span className={`badge outcome-${d.outcome}`}>{d.status}</span> <Ago time={d.receivedAt} />
    </>
  ) : (
    <span className="muted">Never</span>
  );
}

function uses(f: FactoryData, source: string): string[] {
  return f.automations.filter((a) => a.triggers.some((t) => t.path && sourceOf(t.path) === source)).map((a) => a.name);
}

function SlackRow({ f }: { f: FactoryData }) {
  const change = useChange(f.name);
  const [asking, setAsking] = useState(false);
  const source = "integrations/slack";
  const users = uses(f, source);
  const working = f.deliveries.some((d) => d.source === source && d.started?.length);
  const ready =
    SLACK_SECRETS.every((n) => f.secrets.find((s) => s.name === n)?.set) &&
    f.deliveries.some((d) => d.source === source && isUrlCheck(d)) &&
    users.length > 0;
  return (
    <>
    <tr>
      <td>
        <Link to={`/factories/${q(f.name)}`}>{f.name}</Link>
        <div style={{ fontSize: 12 }}>
          <Link to={`/integrations/slack/${q(f.name)}`}>
            {working ? "Working · details" : ready ? "Ready · try a mention" : "Finish setup"}
          </Link>
        </div>
      </td>
      <td>
        <SecretBadges names={SLACK_SECRETS} secrets={f.secrets} />
      </td>
      <td>
        <Address path={`/hooks/${f.name}/${source}`} />
      </td>
      <td>
        {users.length ? users.join(", ") : <Link to={`/automations/new?factory=${q(f.name)}`}>Add an automation</Link>}
      </td>
      <td>
        <Last d={f.deliveries.find((d) => d.source === source)} />
      </td>
      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
        {asking ? (
          <>
            <button
              type="button"
              className="danger"
              disabled={change.isPending}
              onClick={() =>
                change.mutate({
                  build: async (c) => {
                    const m = await c.factoryFile(f.name, "factory.yaml");
                    return { writes: [{ path: "factory.yaml", content: removeIntegration(m.content, "slack"), base: m.sha256 }] };
                  },
                })
              }
            >
              Disconnect
            </button>{" "}
            <button type="button" className="secondary" onClick={() => setAsking(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="secondary" onClick={() => setAsking(true)}>
            Disconnect…
          </button>
        )}
      </td>
    </tr>
    <ErrorRow error={change.error} span={6} />
    </>
  );
}

/** A refused change under the row it came from, across the whole table. */
function ErrorRow({ error, span }: { error: unknown; span: number }) {
  if (!error) return null;
  return (
    <tr>
      <td colSpan={span} style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>
        <ErrorText error={error} />
      </td>
    </tr>
  );
}

function ConnectSlack({ candidates }: { candidates: string[] }) {
  const [factory, setFactory] = useState("");
  const navigate = useNavigate();
  const chosen = factory || candidates[0] || "";
  if (!candidates.length) return null;
  return (
    <form
      className="row"
      style={{ marginTop: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        navigate(`/integrations/slack/${q(chosen)}`);
      }}
    >
      <span>Connect Slack to</span>
      <select aria-label="Factory to connect Slack to" value={chosen} onChange={(e) => setFactory(e.target.value)}>
        {candidates.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      <button type="submit">Connect</button>
      <span className="hint">A step-by-step setup: the Slack app, its secrets, and a first mention.</span>
    </form>
  );
}

function WebhookEditor({
  factories,
  initial,
  onDone,
}: {
  factories: string[];
  initial?: { factory: string; name: string };
  onDone: () => void;
}) {
  const client = useClient();
  const isNew = !initial;
  const [factory, setFactory] = useState(initial?.factory ?? factories[0] ?? "");
  const file = useQuery({
    queryKey: ["file", factory, webhookPath(initial?.name ?? "")],
    queryFn: () => client.factoryFile(factory, webhookPath(initial!.name)),
    enabled: !isNew,
  });
  const [form, setForm] = useState<WebhookForm | undefined>(isNew ? emptyWebhook() : undefined);
  if (!form && file.data) setForm(readWebhook(initial!.name, file.data.content));
  const [shown, setShown] = useState<string[]>([]);
  const change = useChange(factory);
  const set = (p: Partial<WebhookForm>) => setForm((cur) => ({ ...cur!, ...p }));
  if (!form) return <ErrorText error={file.error} />;
  return (
    <form
      className="stack card"
      onSubmit={(e) => {
        e.preventDefault();
        const problems = webhookProblems(form, isNew);
        setShown(problems);
        if (problems.length) return;
        change.mutate(
          {
            build: async (c) => {
              const path = webhookPath(form.name);
              const cur = isNew ? undefined : await c.factoryFile(factory, path);
              const m = await c.factoryFile(factory, "factory.yaml");
              const writes = [{ path, content: writeWebhook(form, cur?.content), base: cur?.sha256 }];
              const next = declareSecrets(m.content, [form.secretName.trim()]);
              if (next !== m.content) writes.push({ path: "factory.yaml", content: next, base: m.sha256 });
              return { writes };
            },
          },
          { onSuccess: onDone },
        );
      }}
    >
      <h3 style={{ margin: 0, fontSize: 15 }}>{isNew ? "Add a custom webhook" : `Edit ${form.name}`}</h3>
      <div className="grid2">
        {isNew && (
          <>
            <label>
              Factory
              <select value={factory} onChange={(e) => setFactory(e.target.value)}>
                {factories.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Name
              <input placeholder="ci-alerts" value={form.name} onChange={(e) => set({ name: e.target.value })} />
            </label>
          </>
        )}
        <label>
          How the sender proves itself
          <select value={form.authMode} onChange={(e) => set({ authMode: e.target.value as AuthMode })}>
            <option value="token">Bearer token in the Authorization header</option>
            <option value="url-token">Token as the last part of the URL</option>
            <option value="signature">Signed body</option>
          </select>
        </label>
        {form.authMode === "signature" && (
          <label>
            Signature scheme
            <select value={form.signatureScheme} onChange={(e) => set({ signatureScheme: e.target.value })}>
              <option value="">Pick one</option>
              {SIGNATURE_SCHEMES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
        <label>
          Secret name
          <input placeholder="CI_WEBHOOK_SECRET" value={form.secretName} onChange={(e) => set({ secretName: e.target.value })} />
        </label>
        <label>
          Delivery id header (optional)
          <input placeholder="X-Delivery-Id" value={form.deliveryIdHeader} onChange={(e) => set({ deliveryIdHeader: e.target.value })} />
        </label>
      </div>
      <label className="inline switch">
        <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Enabled
      </label>
      <p className="hint" style={{ margin: 0 }}>
        The secret's value is the token or signing key the sender uses. Saving declares the name in factory.yaml.
        Set its value with the commands the webhook's row shows once it is saved.
      </p>
      {shown.length > 0 && (
        <ul className="error" role="alert">
          {shown.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <ErrorText error={change.error} />
      <div className="row">
        <button type="submit" disabled={change.isPending || !factory}>
          {change.isPending ? "Checking…" : isNew ? "Add webhook" : "Save"}
        </button>
        <button type="button" className="secondary" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function WebhookRow({ f, name, sha256, onEdit }: { f: FactoryData; name: string; sha256: string; onEdit: () => void }) {
  const client = useClient();
  const path = webhookPath(name);
  const file = useQuery({ queryKey: ["file", f.name, path], queryFn: () => client.factoryFile(f.name, path) });
  const w = file.data ? readWebhook(name, file.data.content) : undefined;
  const change = useChange(f.name);
  const [asking, setAsking] = useState(false);
  const source = `webhooks/${name}`;
  const users = uses(f, source);
  const auth = w ? { token: "bearer token", "url-token": "token in URL", signature: `signed (${w.signatureScheme})` }[w.authMode] : "";
  return (
    <>
    <tr>
      <td style={{ whiteSpace: "nowrap" }}>
        <b>{name}</b> {w && !w.enabled && <span className="badge">disabled</span>}
        <div className="muted" style={{ fontSize: 12 }}>
          <Link to={`/factories/${q(f.name)}`}>{f.name}</Link> · {auth}
        </div>
      </td>
      <td>
        {w && (
          <SecretField
            compact
            name={w.secretName}
            factory={f.name}
            status={f.secrets.find((s) => s.name === w.secretName)}
            generate
          />
        )}
      </td>
      <td>
        <Address path={`/hooks/${f.name}/${source}`} suffix={w?.authMode === "url-token" ? "/<token>" : undefined} />
      </td>
      <td>{users.length ? users.join(", ") : <Link to={`/automations/new?factory=${q(f.name)}`}>Add an automation</Link>}</td>
      <td>
        <Last d={f.deliveries.find((d) => d.source === source)} />
      </td>
      <td style={{ textAlign: "right" }}>
        <button type="button" className="link" onClick={onEdit}>
          Edit
        </button>{" "}
        {asking ? (
          <>
            <button
              type="button"
              className="danger"
              disabled={change.isPending}
              onClick={() => change.mutate({ build: () => ({ deletes: [{ path, base: sha256 }] }) })}
            >
              Remove
            </button>{" "}
            <button type="button" className="secondary" onClick={() => setAsking(false)}>
              Keep
            </button>
          </>
        ) : (
          <button type="button" className="secondary" onClick={() => setAsking(true)}>
            Remove…
          </button>
        )}
      </td>
    </tr>
    <ErrorRow error={change.error} span={6} />
    </>
  );
}

export function Integrations() {
  const client = useClient();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const names = factories.data?.map((f) => f.name) ?? [];
  const per = <T,>(key: string, fn: (n: string) => Promise<T>, refetchInterval?: number) =>
    useQueries({ queries: names.map((n) => ({ queryKey: [key, n], queryFn: () => fn(n), refetchInterval })) });
  const automations = per("automations", (n) => client.automations(n));
  const deliveries = per("deliveries", (n) => client.deliveries(n, 50), 30_000);
  const configs = per("config", (n) => client.factoryConfig(n));
  const secrets = per("secrets", (n) => client.factorySecrets(n), 30_000);
  const files = per("files", (n) => client.factoryFiles(n));
  const data: FactoryData[] = names.map((n, i) => ({
    name: n,
    automations: automations[i]?.data ?? [],
    deliveries: deliveries[i]?.data ?? [],
    config: configs[i]?.data,
    secrets: secrets[i]?.data ?? [],
    webhooks: (files[i]?.data ?? []).flatMap((x) => {
      const m = /^webhooks\/(.+)\.yaml$/.exec(x.path);
      return m ? [{ name: m[1], sha256: x.sha256 }] : [];
    }),
  }));
  const system = useSystem();
  const problem = !system.data?.ingressUrl ? (system.data ? "off" : undefined) : system.data.ingressLocalOnly ? "local" : undefined;
  const github = integrationsFrom(data).find((i) => i.key === "github")!;
  const slack = data.filter((f) => integrationsOf(f.config?.manifest).includes("slack"));
  const noSlack = data.filter((f) => f.config && !integrationsOf(f.config.manifest).includes("slack")).map((f) => f.name);
  const [editing, setEditing] = useState<{ factory: string; name: string } | "new" | undefined>();
  const error = factories.error ?? [...automations, ...configs, ...files].find((a) => a.error)?.error;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Integrations</h1>
          <p>
            Where work comes in. Each row shows the address to paste in the sender, whether ofrd has the secrets, and
            what last arrived. What an event starts is up to the factory's <Link to="/automations">automations</Link>.
          </p>
        </div>
      </div>
      <ErrorText error={error} />
      <IngressHelp problem={problem} />

      <section className="card">
        <h2 style={{ margin: 0, fontSize: 16 }}>Slack</h2>
        <p className="hint" style={{ margin: "2px 0 10px" }}>
          Mentions and messages start tasks through automations; replies in the thread answer the task's questions. Each
          factory gets its own Slack app; its setup page walks through creating it.
        </p>
        {slack.length === 0 ? (
          <Empty>No factory is connected to Slack.</Empty>
        ) : (
          <div className="table-box">
            <table>
              <thead>
                <tr>
                  <th>Factory</th>
                  <th>Secrets</th>
                  <th>Event request URL</th>
                  <th>Automations</th>
                  <th>Last delivery</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {slack.map((f) => (
                  <SlackRow key={f.name} f={f} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ConnectSlack candidates={noSlack} />
      </section>

      <section className="card">
        <h2 style={{ margin: 0, fontSize: 16 }}>GitHub</h2>
        <p className="hint" style={{ margin: "2px 0 10px" }}>
          Issues, pull requests, pushes and CI start tasks through automations with a GitHub trigger. For each factory:
          choose a webhook secret and give it to ofrd as <code>{GITHUB_SECRET}</code>, then add a webhook on the repository
          (or organization) with the address below, content type <code>application/json</code>, and the same secret.
        </p>
        {github.endpoints.length === 0 ? (
          <Empty>
            No automation listens to GitHub yet. <Link to="/automations/new?provider=github">Add one</Link>.
          </Empty>
        ) : (
          <div className="stack">
            {github.endpoints.map((e) => {
              const f = data.find((x) => x.name === e.factory);
              const repos = (f?.config?.manifest?.repositories as { owner: string; name: string; codeForge?: string }[] | undefined) ?? [];
              const onGitHub = repos.filter((r) => !r.codeForge || r.codeForge === "github");
              return (
                <div key={e.factory} className="card" style={{ margin: 0 }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <b>
                      <Link to={`/automations?factory=${q(e.factory)}`}>{e.factory}</Link>
                    </b>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {e.events.join(", ")} · last delivery <Last d={e.last} />
                    </span>
                  </div>
                  <SecretField
                    name={GITHUB_SECRET}
                    factory={e.factory}
                    status={f?.secrets.find((s) => s.name === GITHUB_SECRET)}
                    label="the webhook's secret"
                    generate
                  />
                  <div style={{ margin: "6px 0" }}>
                    Payload URL: <Address path={e.path ?? ""} />
                  </div>
                  {onGitHub.length > 0 && (
                    <div style={{ fontSize: 13 }}>
                      Add the webhook on{" "}
                      {onGitHub.map((r, i) => (
                        <span key={`${r.owner}/${r.name}`}>
                          {i ? ", " : ""}
                          <a href={`https://github.com/${r.owner}/${r.name}/settings/hooks/new`} target="_blank" rel="noreferrer">
                            {r.owner}/{r.name}
                          </a>
                        </span>
                      ))}
                      .
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Custom webhooks</h2>
          {editing !== "new" && names.length > 0 && (
            <button type="button" className="secondary" onClick={() => setEditing("new")}>
              Add webhook
            </button>
          )}
        </div>
        <p className="hint" style={{ margin: "2px 0 10px" }}>
          Any system that can POST: CI, monitoring, forms. Each is <code>webhooks/&lt;name&gt;.yaml</code> in its factory.
        </p>
        {editing === "new" && <WebhookEditor factories={names} onDone={() => setEditing(undefined)} />}
        {editing && editing !== "new" && (
          <WebhookEditor key={`${editing.factory}/${editing.name}`} factories={names} initial={editing} onDone={() => setEditing(undefined)} />
        )}
        {data.every((f) => f.webhooks.length === 0) ? (
          <Empty>No custom webhooks.</Empty>
        ) : (
          <div className="table-box" style={{ marginTop: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>Webhook</th>
                  <th>Secret</th>
                  <th>Address</th>
                  <th>Automations</th>
                  <th>Last delivery</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.flatMap((f) =>
                  f.webhooks.map((w) => (
                    <WebhookRow
                      key={`${f.name}/${w.name}`}
                      f={f}
                      name={w.name}
                      sha256={w.sha256}
                      onEdit={() => setEditing({ factory: f.name, name: w.name })}
                    />
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="hint">
        ofr only reads secrets: set each with <code>ofrd-service secret set NAME</code>, then run{" "}
        <code>ofrd-service restart</code>. <Link to="/secrets">Secrets</Link> lists every one and whether it is set.
      </p>
    </div>
  );
}
