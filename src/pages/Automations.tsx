// What starts work on its own, for one factory: its automations, firing one
// by hand (with a payload, as a webhook would send), and the deliveries ofrd
// received. Automations are files in the factory; this page reads them.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { useAnswerer, useClient } from "../connection";
import type { AutomationView, TriggerSummary } from "../api/types";
import { Ago, Empty, ErrorText, TaskLink, targetText } from "../components/bits";

export function triggerText(t: TriggerSummary): string {
  const what = [t.provider, t.event].filter(Boolean).join(" ");
  if (t.cron) return `${what} ${t.cron}`;
  if (t.schedule) return `${what} ${t.schedule}`;
  return what;
}

/** A payload typed by hand: empty is none, otherwise it must be JSON. */
export function parsePayload(text: string): { payload?: unknown } | string {
  if (!text.trim()) return {};
  try {
    return { payload: JSON.parse(text) };
  } catch (e) {
    return `The payload is not JSON: ${(e as Error).message}`;
  }
}

function Row({ factory, a }: { factory: string; a: AutomationView }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const fire = useMutation({
    mutationFn: () => client.fire(factory, a.name, { by }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  const next = a.triggers.map((t) => t.nextFire).find(Boolean);
  const url = a.triggers.map((t) => t.url).find(Boolean);
  return (
    <tr>
      <td>
        <strong>{a.displayName ?? a.name}</strong> {!a.enabled && <span className="badge">disabled</span>}
        <div className="muted" style={{ fontSize: 12 }}>
          <code>{a.name}</code>
        </div>
      </td>
      <td>
        {a.triggers.map((t, i) => (
          <div key={i}>{triggerText(t)}</div>
        ))}
        {url && (
          <div style={{ fontSize: 12 }}>
            <code>{url}</code>{" "}
            <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(url)}>
              copy
            </button>
          </div>
        )}
      </td>
      <td>{targetText(a.target)}</td>
      <td>{next ? new Date(next).toLocaleString() : <span className="muted">On event</span>}</td>
      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
        <button type="button" className="secondary" onClick={() => fire.mutate()} disabled={fire.isPending}>
          Fire now
        </button>
        {fire.data && (
          <div className="muted" style={{ fontSize: 12 }}>
            started <TaskLink id={fire.data.id} />
          </div>
        )}
        <ErrorText error={fire.error} />
      </td>
    </tr>
  );
}

function FireWithPayload({ factory, automations }: { factory: string; automations: AutomationView[] }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [formError, setFormError] = useState("");
  const chosen = name || automations[0]?.name || "";
  const fire = useMutation({
    mutationFn: (payload: { payload?: unknown }) => client.fire(factory, chosen, { ...payload, by }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  return (
    <section className="card">
      <h2 style={{ margin: "0 0 6px", fontSize: 15 }}>Fire with a payload</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Start an automation as if its event had arrived, with the body you paste here.
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const p = parsePayload(text);
          if (typeof p === "string") return setFormError(p);
          setFormError("");
          fire.mutate(p);
        }}
      >
        <label>
          Automation
          <select value={chosen} onChange={(e) => setName(e.target.value)}>
            {automations.map((a) => (
              <option key={a.name} value={a.name}>
                {a.displayName ?? a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Payload (JSON)
          <textarea
            rows={5}
            spellCheck={false}
            style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 13 }}
            placeholder='{"status": "failed", "branch": "main"}'
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {formError && <div className="error">{formError}</div>}
        <ErrorText error={fire.error} />
        <div>
          <button type="submit" disabled={fire.isPending || !chosen}>
            Fire {chosen}
          </button>
          {fire.data && (
            <span className="muted">
              {" "}
              started <TaskLink id={fire.data.id} />
            </span>
          )}
        </div>
      </form>
    </section>
  );
}

export function Automations() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const factory = params.get("factory") || factories.data?.[0]?.name || "";
  const automations = useQuery({
    queryKey: ["automations", factory],
    queryFn: () => client.automations(factory),
    enabled: !!factory,
  });
  const deliveries = useQuery({
    queryKey: ["deliveries", factory],
    queryFn: () => client.deliveries(factory, 50),
    enabled: !!factory,
    refetchInterval: 10_000,
  });

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Automations</h1>
          <p>What starts work on its own: schedules, webhooks, GitHub and Slack events.</p>
        </div>
        <select aria-label="Factory" value={factory} onChange={(e) => setParams({ factory: e.target.value })}>
          {factories.data?.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      <ErrorText error={factories.error ?? automations.error} />
      {automations.isSuccess && automations.data.length === 0 && (
        <Empty>No automations. Add one as automations/&lt;name&gt;/automation.md in the factory, then reload it.</Empty>
      )}
      {automations.data && automations.data.length > 0 && (
        <>
          <div className="table-box">
            <table>
              <thead>
                <tr>
                  <th>Automation</th>
                  <th>Trigger</th>
                  <th>Starts</th>
                  <th>Next</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {automations.data.map((a) => (
                  <Row key={a.name} factory={factory} a={a} />
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 16 }}>
            <FireWithPayload factory={factory} automations={automations.data} />
          </div>
        </>
      )}

      <h2 className="k">Deliveries</h2>
      <ErrorText error={deliveries.error} />
      {deliveries.isSuccess && deliveries.data.length === 0 && <Empty>No webhook deliveries yet.</Empty>}
      {deliveries.data && deliveries.data.length > 0 && (
        <div className="table-box">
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
        </div>
      )}
    </div>
  );
}
