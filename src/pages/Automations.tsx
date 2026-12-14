// What starts work on its own, across factories: its automations, firing one
// by hand (with a payload, as a webhook would send), and the deliveries ofrd
// received. Automations are files in the factory; this page reads them.

import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useAnswerer, useClient } from "../connection";
import type { AutomationView, TaskView, TriggerSummary } from "../api/types";
import { Ago, Empty, ErrorText, TaskLink, targetText } from "../components/bits";
import { useChange } from "../factoryData";
import { automationPath, setAutomationEnabled } from "../edit";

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


const DAY = 86_400_000;

interface Entry {
  factory: string;
  a: AutomationView;
}

/** What one automation started in the last 7 days, from the task list. */
export function lastWeek(tasks: TaskView[], factory: string, automation: string, now = Date.now()) {
  const mine = tasks.filter(
    (t) => t.factory === factory && t.trigger?.automation === automation && now - Date.parse(t.createdAt) < 7 * DAY,
  );
  return { runs: mine.length, done: mine.filter((t) => t.state === "SUCCEEDED").length, last: mine[0]?.createdAt };
}

function Row({ entry, tasks, showFactory }: { entry: Entry; tasks: TaskView[]; showFactory: boolean }) {
  const { factory, a } = entry;
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const fire = useMutation({
    mutationFn: () => client.fire(factory, a.name, { by }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  const toggle = useChange(factory);
  const path = automationPath(a.name);
  const flip = () =>
    toggle.mutate({
      build: async (c) => {
        const f = await c.factoryFile(factory, path);
        return { writes: [{ path, content: setAutomationEnabled(f.content, !a.enabled), base: f.sha256 }] };
      },
    });
  const next = a.triggers.map((t) => t.nextFire).find(Boolean);
  const url = a.triggers.map((t) => t.url).find(Boolean);
  const week = lastWeek(tasks, factory, a.name);
  return (
    <tr>
      <td>
        <Link to={`/automations/${encodeURIComponent(factory)}/${encodeURIComponent(a.name)}`}>
          <strong>{a.displayName ?? a.name}</strong>
        </Link>
        <div className="muted" style={{ fontSize: 12 }}>
          <code>{a.name}</code>
        </div>
        <label className="switch" style={{ fontSize: 12, marginTop: 4 }}>
          <input type="checkbox" checked={a.enabled} disabled={toggle.isPending} onChange={flip} />
          {a.enabled ? "Enabled" : "Disabled"}
        </label>
        <ErrorText error={toggle.error} />
      </td>
      {showFactory && <td>{factory}</td>}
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
      <td>
        {!a.enabled ? (
          <span className="muted">Paused</span>
        ) : next ? (
          <>Next {new Date(next).toLocaleString()}</>
        ) : week.last ? (
          <>
            Last <Ago time={week.last} />
          </>
        ) : (
          <span className="muted">On event</span>
        )}
      </td>
      <td>
        {week.runs ? (
          <Link to={`/tasks?view=list&factory=${encodeURIComponent(factory)}`}>
            {week.runs} {week.runs === 1 ? "run" : "runs"} · {week.done} done
          </Link>
        ) : (
          <span className="muted">none</span>
        )}
      </td>
      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
        <Link to={`/automations/${encodeURIComponent(factory)}/${encodeURIComponent(a.name)}`}>Edit</Link>{" "}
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

function FireWithPayload({ entries }: { entries: Entry[] }) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  const [key, setKey] = useState("");
  const [text, setText] = useState("");
  const [formError, setFormError] = useState("");
  const keyOf = (e: Entry) => `${e.factory}/${e.a.name}`;
  const chosen = entries.find((e) => keyOf(e) === key) ?? entries[0];
  const fire = useMutation({
    mutationFn: (payload: { payload?: unknown }) => client.fire(chosen.factory, chosen.a.name, { ...payload, by }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }),
  });
  if (!chosen) return null;
  return (
    <section className="card">
      <h2 style={{ margin: "0 0 6px", fontSize: 15 }}>Fire with a payload</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        Start an event or webhook automation as if its event had arrived, with a sample body you paste here.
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
          <select value={keyOf(chosen)} onChange={(e) => setKey(e.target.value)}>
            {entries.map((e) => (
              <option key={keyOf(e)} value={keyOf(e)}>
                {e.factory} · {e.a.displayName ?? e.a.name}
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
          <button type="submit" disabled={fire.isPending}>
            Fire {chosen.a.name}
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
  const only = params.get("factory") ?? "";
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
  const tasks = useQuery({
    queryKey: ["tasks", "recent"],
    queryFn: () => client.tasks({ limit: 200 }),
    refetchInterval: 15_000,
  });
  const entries: Entry[] = names.flatMap((f, i) => (automations[i]?.data ?? []).map((a) => ({ factory: f, a })));
  const allDeliveries = deliveries
    .flatMap((d) => d.data ?? [])
    .sort((x, y) => Date.parse(y.receivedAt) - Date.parse(x.receivedAt));
  const loaded = automations.length > 0 && automations.every((q) => q.isSuccess);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Automations</h1>
          <p>Everything that starts work on its own, across factories: schedules, webhooks, GitHub and Slack events.</p>
        </div>
        <div className="row">
        <Link to={`/automations/new${only ? `?factory=${encodeURIComponent(only)}` : ""}`} className="new-link">
          New automation
        </Link>
        <select
          aria-label="Factory"
          value={only}
          onChange={(e) => setParams(e.target.value ? { factory: e.target.value } : {})}
        >
          <option value="">All factories</option>
          {factories.data?.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
        </div>
      </div>
      <ErrorText error={factories.error ?? automations.find((q) => q.error)?.error} />
      {loaded && entries.length === 0 && (
        <Empty>No automations yet. New automation adds one.</Empty>
      )}
      {entries.length > 0 && (
        <>
          <div className="table-box">
            <table>
              <thead>
                <tr>
                  <th>Automation</th>
                  {!only && <th>Factory</th>}
                  <th>Trigger</th>
                  <th>Starts</th>
                  <th>Next or last</th>
                  <th>Last 7 days</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <Row key={`${e.factory}/${e.a.name}`} entry={e} tasks={tasks.data ?? []} showFactory={!only} />
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 16 }}>
            <FireWithPayload entries={entries} />
          </div>
        </>
      )}

      <p className="hint">
        Each automation is a file in its factory, <code>automations/&lt;name&gt;/automation.md</code>: the trigger in the
        front matter, the prompt as the body. The form writes it; ofrd checks the factory before saving.
      </p>

      <h2 className="k">Deliveries · the last 50 per factory</h2>
      <ErrorText error={deliveries.find((q) => q.error)?.error} />
      {deliveries.length > 0 && deliveries.every((q) => q.isSuccess) && allDeliveries.length === 0 && (
        <Empty>No webhook deliveries yet.</Empty>
      )}
      {allDeliveries.length > 0 && (
        <div className="table-box">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                {!only && <th>Factory</th>}
                <th>Source</th>
                <th>Status</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {allDeliveries.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Ago time={d.receivedAt} />
                  </td>
                  {!only && <td>{d.factory}</td>}
                  <td>
                    {d.source}
                    {(d.provider || d.event) && <span className="muted"> · {[d.provider, d.event].filter(Boolean).join(" ")}</span>}
                  </td>
                  <td>
                    <span className={`badge outcome-${d.outcome}`}>{d.status}</span>
                  </td>
                  <td>
                    {d.started?.length
                      ? d.started.map((s) => (
                          <span key={s.task}>
                            Matched {s.automation} → <TaskLink id={s.task} />{" "}
                          </span>
                        ))
                      : d.outcome === "accepted" && !d.note
                        ? "No automation matched"
                        : null}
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
