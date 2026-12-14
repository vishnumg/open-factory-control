// Where work comes in: each place that sends ofrd events (Slack, GitHub,
// custom webhooks), per factory, with the URL to paste there and the last
// delivery. Read from each factory's automations and deliveries; managing an
// automation happens on the Automations page.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useClient } from "../connection";
import type { AutomationView, DeliveryView } from "../api/types";
import { Ago, Empty, ErrorText } from "../components/bits";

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

export function Integrations() {
  const client = useClient();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const names = factories.data?.map((f) => f.name) ?? [];
  const automations = useQueries({
    queries: names.map((n) => ({ queryKey: ["automations", n], queryFn: () => client.automations(n) })),
  });
  const deliveries = useQueries({
    queries: names.map((n) => ({
      queryKey: ["deliveries", n],
      queryFn: () => client.deliveries(n, 50),
      refetchInterval: 30_000,
    })),
  });
  const integrations = integrationsFrom(
    names.map((n, i) => ({ name: n, automations: automations[i]?.data ?? [], deliveries: deliveries[i]?.data ?? [] })),
  );
  const error = factories.error ?? automations.find((a) => a.error)?.error;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Integrations</h1>
          <p>
            Where work comes in. A factory declares these in its files; this page shows each one's address to paste into
            the sender and what last arrived.
          </p>
        </div>
      </div>
      <ErrorText error={error} />
      {integrations.map((i) => (
        <section key={i.key} className="card">
          <h2 style={{ margin: 0, fontSize: 16 }}>{i.name}</h2>
          <p className="hint" style={{ margin: "2px 0 10px" }}>
            {i.about}
          </p>
          {i.endpoints.length === 0 ? (
            <Empty>No factory uses this yet.</Empty>
          ) : (
            <div className="table-box">
              <table>
                <thead>
                  <tr>
                    <th>Factory</th>
                    <th>Events</th>
                    <th>Address to paste in the sender</th>
                    <th>Last delivery</th>
                  </tr>
                </thead>
                <tbody>
                  {i.endpoints.map((e) => (
                    <tr key={`${e.factory}/${e.source}`}>
                      <td>
                        <Link to={`/automations?factory=${encodeURIComponent(e.factory)}`}>{e.factory}</Link>
                      </td>
                      <td>{e.events.join(", ")}</td>
                      <td>
                        <code>{e.url ?? e.path}</code>{" "}
                        <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(e.url ?? e.path ?? "")}>
                          copy
                        </button>
                        {!e.url && <div className="hint">Relative to ofrd's ingress listener.</div>}
                      </td>
                      <td>
                        {e.last ? (
                          <>
                            <span className={`badge outcome-${e.last.outcome}`}>{e.last.status}</span>{" "}
                            <Ago time={e.last.receivedAt} />
                          </>
                        ) : (
                          <span className="muted">Never</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      <p className="hint">
        Whether each integration's secrets are set shows on <Link to="/secrets">Secrets</Link> once ofrd reports them.
      </p>
    </div>
  );
}
