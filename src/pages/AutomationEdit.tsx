// Add or edit an automation: automations/<name>/automation.md, written from
// a form. The form owns the target, the trigger and the prompt; any other
// keys in the file (model, runner, secrets…) and its comments stay. Saving a
// Slack or GitHub trigger also declares what factory.yaml needs for it.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { Client } from "../api/client";
import type { FactoryChanges } from "../api/types";
import { ErrorText } from "../components/bits";
import { readIfAny, useChange, useConfig, useFiles } from "../factoryData";
import {
  CATALOG,
  GITHUB_SECRET,
  SLACK_SECRETS,
  addIntegration,
  automationPath,
  automationProblems,
  declareSecrets,
  emptyAutomation,
  integrations,
  listKeys,
  readAutomation,
  writeAutomation,
  type AutomationForm,
  type Provider,
} from "../edit";

const q = encodeURIComponent;

const KEY_HELP: Record<string, string> = {
  repos: "owner/name",
  labels: "bug, needs-triage",
  authors: "GitHub logins",
  keywords: "words in the text",
  base_branches: "main",
  branches: "main, release/*",
  conclusions: "failure, timed_out",
  workflows: "CI",
  review_states: "approved, changes_requested",
  channels: "#ops, #support (looked up by name)",
  channel_ids: "C0123456789",
  users: "@ana (looked up by name)",
  user_ids: "U0123456789",
  emojis: "eyes, rocket",
  itemUsers: "@ana",
  item_user_ids: "U0123456789",
};

/** factory.yaml as the trigger needs it, or undefined when it already is. */
function manifestFor(provider: Provider, text: string, manifest: Record<string, unknown>): string | undefined {
  let out = text;
  if (provider === "slack" && !integrations(manifest).includes("slack")) out = addIntegration(out, "slack", SLACK_SECRETS);
  else if (provider === "slack") out = declareSecrets(out, SLACK_SECRETS);
  if (provider === "github") out = declareSecrets(out, [GITHUB_SECRET]);
  return out === text ? undefined : out;
}

export function AutomationEdit() {
  const params = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const client = useClient();
  const isNew = !params.name;
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const [factory, setFactory] = useState(params.factory ?? search.get("factory") ?? "");
  useEffect(() => {
    if (!factory && factories.data?.length) setFactory(factories.data[0].name);
  }, [factory, factories.data]);
  const f = factories.data?.find((x) => x.name === factory);
  const config = useConfig(factory);
  const files = useFiles(factory);
  const path = automationPath(params.name ?? "");
  const file = useQuery({
    queryKey: ["file", factory, path],
    queryFn: () => client.factoryFile(factory, path),
    enabled: !isNew && !!factory,
  });
  const [form, setForm] = useState<AutomationForm | undefined>(() => {
    if (!isNew) return undefined;
    const provider = search.get("provider") as Provider | null;
    const event = provider && CATALOG[provider] ? Object.keys(CATALOG[provider].events)[0] : undefined;
    return provider && event ? { ...emptyAutomation(), provider, event } : emptyAutomation();
  });
  const [simple, setSimple] = useState(true);
  const [shown, setShown] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!isNew && file.data && !form) {
      const r = readAutomation(params.name!, file.data.content);
      setForm(r.form);
      setSimple(r.simple);
    }
  }, [isNew, file.data, form, params.name]);
  const change = useChange(factory);
  const set = (patch: Partial<AutomationForm>) => setForm((cur) => ({ ...cur!, ...patch }));

  const stages = Object.keys(config.data?.resolved.stages ?? {});
  const webhooks = (files.data ?? [])
    .map((x) => /^webhooks\/(.+)\.yaml$/.exec(x.path)?.[1])
    .filter((x): x is string => !!x);
  const manifest = config.data?.manifest ?? {};
  const done = () => navigate(`/automations?factory=${q(factory)}`);

  const save = (form: AutomationForm) => {
    const problems = automationProblems(form, isNew);
    setShown(problems);
    if (problems.length) return;
    change.mutate(
      {
        build: async (c: Client): Promise<FactoryChanges> => {
          const p = automationPath(form.name);
          const current = isNew ? undefined : await readIfAny(c, factory, p);
          const writes = [{ path: p, content: writeAutomation(form, current?.content, !simple), base: current?.sha256 }];
          if (simple) {
            const m = await c.factoryFile(factory, "factory.yaml");
            const next = manifestFor(form.provider, m.content, manifest);
            if (next) writes.push({ path: "factory.yaml", content: next, base: m.sha256 });
          }
          return { writes };
        },
      },
      { onSuccess: done },
    );
  };

  const remove = () =>
    change.mutate(
      {
        build: () => ({
          deletes: (files.data ?? [])
            .filter((x) => x.path.startsWith(`automations/${params.name}/`))
            .map((x) => ({ path: x.path, base: x.sha256 })),
        }),
      },
      { onSuccess: done },
    );

  const events = form ? Object.keys(CATALOG[form.provider]?.events ?? {}) : [];
  const keys = form ? listKeys(form.provider, form.event) : [];
  const canSkipBots = form && CATALOG[form.provider]?.events[form.event]?.includes("skip_bots");

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="hint">
            <Link to={`/automations${factory ? `?factory=${q(factory)}` : ""}`}>Automations</Link> /
          </div>
          <h1>{isNew ? "New automation" : form?.displayName || params.name}</h1>
          <p>
            Starts a task when its trigger fires. Saved as <code>{automationPath(form?.name || "<name>")}</code> in the
            factory; ofrd checks it before it writes.
          </p>
        </div>
        {!isNew && (
          <Link to={`/factories/${q(factory)}/files?path=${q(path)}`} className="new-link secondary-link">
            Edit the file
          </Link>
        )}
      </div>
      <ErrorText error={factories.error ?? file.error ?? config.error} />
      {form && (
        <form
          className="stack card"
          style={{ maxWidth: 720 }}
          onSubmit={(e) => {
            e.preventDefault();
            save(form);
          }}
        >
          {isNew && (
            <div className="grid2">
              <label>
                Factory
                <select value={factory} onChange={(e) => setFactory(e.target.value)}>
                  {factories.data?.map((x) => (
                    <option key={x.name} value={x.name}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Name
                <input placeholder="nightly-deps" value={form.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
            </div>
          )}
          <div className="grid2">
            <label>
              Display name (optional)
              <input placeholder="Nightly dependency update" value={form.displayName} onChange={(e) => set({ displayName: e.target.value })} />
            </label>
            <label className="inline switch" style={{ alignSelf: "end" }}>
              <input type="checkbox" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
              Enabled
            </label>
          </div>

          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">Starts</legend>
            <div className="grid2">
              <select
                aria-label="Starts"
                value={form.targetKind}
                onChange={(e) => set({ targetKind: e.target.value as AutomationForm["targetKind"], targetName: "" })}
              >
                <option value="foreman">The foreman{f ? ` (${f.foreman})` : ""}</option>
                <option value="worker">A worker</option>
                {stages.length > 0 && <option value="stage">A blueprint stage</option>}
              </select>
              {form.targetKind === "worker" && (
                <select aria-label="Worker" value={form.targetName} onChange={(e) => set({ targetName: e.target.value })}>
                  <option value="">Pick a worker</option>
                  {f?.workers.map((w) => (
                    <option key={w}>{w}</option>
                  ))}
                </select>
              )}
              {form.targetKind === "stage" && (
                <select aria-label="Stage" value={form.targetName} onChange={(e) => set({ targetName: e.target.value })}>
                  <option value="">Pick a stage</option>
                  {stages.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
            </div>
          </fieldset>

          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">Trigger</legend>
            {!simple ? (
              <p className="callout">
                This automation has triggers the form cannot show (several triggers, a named schedule, or a filter with
                in/not_in). They stay as they are; change them in{" "}
                <Link to={`/factories/${q(factory)}/files?path=${q(path)}`}>the file</Link>.
              </p>
            ) : (
              <>
                <div className="grid2">
                  <label>
                    Source
                    <select
                      value={form.provider}
                      onChange={(e) => {
                        const provider = e.target.value as Provider;
                        set({ provider, event: Object.keys(CATALOG[provider].events)[0], filters: {} });
                      }}
                    >
                      {(Object.keys(CATALOG) as Provider[]).map((p) => (
                        <option key={p} value={p}>
                          {CATALOG[p].label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {form.provider !== "schedule" && form.provider !== "webhook" && (
                    <label>
                      Event
                      <select value={form.event} onChange={(e) => set({ event: e.target.value })}>
                        {events.map((ev) => (
                          <option key={ev}>{ev}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {form.provider === "schedule" && (
                    <label>
                      When (cron, UTC)
                      <input value={form.cron} onChange={(e) => set({ cron: e.target.value })} placeholder="0 9 * * 1-5" />
                    </label>
                  )}
                  {form.provider === "webhook" && (
                    <label>
                      Webhook
                      <select value={form.webhook} onChange={(e) => set({ webhook: e.target.value })}>
                        <option value="">Pick a webhook</option>
                        {webhooks.map((w) => (
                          <option key={w}>{w}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {form.provider === "schedule" && (
                  <p className="hint" style={{ margin: 0 }}>
                    Five fields in UTC, such as <code>0 9 * * 1-5</code> (weekdays at 09:00), or <code>@daily</code>,{" "}
                    <code>@every 1h</code>.
                  </p>
                )}
                {form.provider === "webhook" && webhooks.length === 0 && (
                  <p className="callout">
                    This factory has no webhooks yet. Add one on <Link to="/integrations">Integrations</Link> first.
                  </p>
                )}
                {form.provider === "webhook" && (
                  <label>
                    Only when the payload matches (optional, YAML)
                    <textarea
                      className="code"
                      rows={3}
                      placeholder={"status: [failed]"}
                      value={form.payload}
                      onChange={(e) => set({ payload: e.target.value })}
                    />
                  </label>
                )}
                {keys.length > 0 && (
                  <div className="grid2">
                    {keys.map((k) => (
                      <label key={k}>
                        {k} <span className="muted">(optional)</span>
                        <input
                          placeholder={KEY_HELP[k]}
                          value={form.filters[k] ?? ""}
                          onChange={(e) => set({ filters: { ...form.filters, [k]: e.target.value } })}
                        />
                      </label>
                    ))}
                  </div>
                )}
                {canSkipBots && (
                  <label className="inline switch">
                    <input type="checkbox" checked={form.skipBots} onChange={(e) => set({ skipBots: e.target.checked })} />
                    Skip events from bots
                  </label>
                )}
                {form.provider === "slack" && !integrations(manifest).includes("slack") && (
                  <p className="callout">
                    Slack is not connected to {factory} yet. Saving also adds it to factory.yaml and declares{" "}
                    {SLACK_SECRETS.join(" and ")}.
                  </p>
                )}
                {form.provider === "github" && (
                  <p className="hint" style={{ margin: 0 }}>
                    GitHub sends events to the factory's GitHub address on <Link to="/integrations">Integrations</Link>,
                    signed with {GITHUB_SECRET}, which saving declares if factory.yaml lacks it.
                  </p>
                )}
              </>
            )}
          </fieldset>

          <label>
            Prompt
            <textarea
              rows={6}
              value={form.prompt}
              onChange={(e) => set({ prompt: e.target.value })}
              placeholder="What the task should do. The event payload is at /ofr/event-payload.json."
            />
          </label>

          {shown.length > 0 && (
            <ul className="error" role="alert">
              {shown.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <ErrorText error={change.error} />
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="row">
              <button type="submit" disabled={change.isPending || !factory}>
                {change.isPending ? "Checking…" : isNew ? "Create automation" : "Save"}
              </button>
              <button type="button" className="secondary" onClick={done}>
                Cancel
              </button>
            </div>
            {!isNew &&
              (asking ? (
                <span className="row">
                  <button type="button" className="danger" disabled={change.isPending} onClick={remove}>
                    Delete automation
                  </button>
                  <button type="button" className="secondary" onClick={() => setAsking(false)}>
                    Keep it
                  </button>
                </span>
              ) : (
                <button type="button" className="secondary" onClick={() => setAsking(true)}>
                  Delete…
                </button>
              ))}
          </div>
        </form>
      )}
    </div>
  );
}
