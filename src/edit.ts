// Building change sets for ofrd: every form in the control centre edits the
// factory's own files, and ofrd checks the factory as changed before it
// writes anything. YAML is edited with the `yaml` library's document API so
// comments and key order survive.

import { Document, isMap, isSeq, parseDocument, YAMLMap, YAMLSeq } from "yaml";

// ---------------------------------------------------------------------------
// ofr's event catalog (ofr-core triggers.rs): providers, events, filter keys.

export type Provider = "schedule" | "github" | "slack" | "webhook";

const GH_BASE = ["repos", "labels", "authors", "skip_bots"];
const SLACK_MSG = ["channels", "channel_ids", "users", "user_ids", "keywords"];

export const CATALOG: Record<Provider, { label: string; events: Record<string, string[]> }> = {
  schedule: { label: "Schedule", events: { cron_fired: [] } },
  github: {
    label: "GitHub",
    events: {
      issue_created: [...GH_BASE, "keywords"],
      issue_labeled: GH_BASE,
      issue_commented: [...GH_BASE, "keywords"],
      pull_request_commented: [...GH_BASE, "keywords"],
      pull_request_opened: [...GH_BASE, "keywords", "base_branches"],
      pull_request_review_submitted: [...GH_BASE, "keywords", "review_states"],
      push: ["repos", "branches", "skip_bots"],
      check_suite_completed: ["repos", "branches", "conclusions", "skip_bots"],
      workflow_run_completed: ["repos", "branches", "conclusions", "workflows", "authors", "skip_bots"],
    },
  },
  slack: {
    label: "Slack",
    events: {
      app_mention: SLACK_MSG,
      message_dm: SLACK_MSG,
      message_posted: SLACK_MSG,
      reaction_added: [...SLACK_MSG, "emojis", "itemUsers", "item_user_ids"],
      member_joined_channel: ["channels", "channel_ids", "users", "user_ids"],
    },
  },
  webhook: { label: "Custom webhook", events: { received: ["webhook_ids", "payload"] } },
};

/** Filter keys the form shows as a comma-separated list. */
export function listKeys(provider: Provider, event: string): string[] {
  return (CATALOG[provider]?.events[event] ?? []).filter((k) => !["skip_bots", "webhook_ids", "payload"].includes(k));
}

export const SLACK_SECRETS = ["SLACK_SIGNING_SECRET", "SLACK_BOT_TOKEN"];
export const GITHUB_SECRET = "GITHUB_WEBHOOK_SECRET";
export const SIGNATURE_SCHEMES = ["github", "standard-webhooks", "slack"];

// ---------------------------------------------------------------------------
// Markdown with YAML front matter.

export function splitFrontMatter(text: string): { front: string; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text);
  if (!m) return { front: "", body: text };
  return { front: m[1], body: m[2] };
}

export function joinFrontMatter(doc: Document, body: string): string {
  const front = doc.toString().replace(/\n+$/, "");
  return `---\n${front}\n---\n${body.replace(/^\n+/, "")}${body.endsWith("\n") ? "" : "\n"}`;
}

function docOf(text: string): Document {
  if (!text.trim()) {
    const fresh = new Document();
    fresh.contents = fresh.createNode({}) as YAMLMap;
    return fresh;
  }
  const parsed = parseDocument(text);
  if (parsed.errors.length) throw new Error(parsed.errors[0].message);
  const doc = parsed as unknown as Document;
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as YAMLMap;
  return doc;
}

/** Set a key, or delete it when the value is undefined or empty. */
function setOrDelete(doc: Document, key: string, value: unknown) {
  if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) doc.delete(key);
  else doc.set(key, value);
}

// ---------------------------------------------------------------------------
// Automations: automations/<name>/automation.md.

export type TargetKind = "foreman" | "worker" | "stage";

export interface AutomationForm {
  name: string;
  displayName: string;
  enabled: boolean;
  targetKind: TargetKind;
  targetName: string;
  provider: Provider;
  event: string;
  cron: string;
  /** List filter keys, each a comma-separated list. */
  filters: Record<string, string>;
  skipBots: boolean;
  webhook: string;
  /** The payload filter as YAML, or empty. */
  payload: string;
  prompt: string;
}

export function emptyAutomation(): AutomationForm {
  return {
    name: "",
    displayName: "",
    enabled: true,
    targetKind: "foreman",
    targetName: "",
    provider: "schedule",
    event: "cron_fired",
    cron: "0 9 * * 1-5",
    filters: {},
    skipBots: false,
    webhook: "",
    payload: "",
    prompt: "",
  };
}

export const automationPath = (name: string) => `automations/${name}/automation.md`;

/** A name the spec accepts for a directory resource: lowercase words joined by hyphens. */
export function nameProblem(name: string): string | undefined {
  if (!name) return "A name is required.";
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return "Use lowercase letters, digits and hyphens.";
  return undefined;
}

/**
 * Read an automation file into the form. `simple` is false when its triggers
 * are more than the form can show (several triggers, or a filter that is not
 * a plain list); then the form leaves the triggers as they are.
 */
export function readAutomation(name: string, text: string): { form: AutomationForm; simple: boolean } {
  const { front, body } = splitFrontMatter(text);
  const fm = (docOf(front).toJS() ?? {}) as Record<string, unknown>;
  const form = emptyAutomation();
  form.name = name;
  form.displayName = typeof fm.displayName === "string" ? fm.displayName : "";
  form.enabled = fm.enabled !== false;
  if (typeof fm.stage === "string") {
    form.targetKind = "stage";
    form.targetName = fm.stage;
  } else if (typeof fm.worker === "string") {
    form.targetKind = "worker";
    form.targetName = fm.worker;
  }
  form.prompt = body.replace(/\n$/, "");
  const triggers = Array.isArray(fm.triggers) ? (fm.triggers as Record<string, unknown>[]) : [];
  let simple = triggers.length === 1;
  const t = triggers[0];
  if (t) {
    form.provider = (t.provider as Provider) ?? "schedule";
    form.event = String(t.event ?? "");
    if (!(form.provider in CATALOG)) simple = false;
    const schedule = t.schedule as { cron?: string; name?: string } | undefined;
    form.cron = schedule?.cron ?? "";
    if (schedule?.name) simple = false;
    const filter = (t.filter ?? {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(filter)) {
      if (k === "skip_bots" && typeof v === "boolean") form.skipBots = v;
      else if (k === "webhook_ids" && Array.isArray(v) && v.length === 1) form.webhook = String(v[0]);
      else if (k === "payload") form.payload = new Document(v).toString().trim();
      else if (Array.isArray(v) && v.every((x) => typeof x === "string")) form.filters[k] = v.join(", ");
      else simple = false;
    }
  }
  return { form, simple };
}

export function splitList(s: string | undefined): string[] {
  return (s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

/** The trigger the form describes, as the file writes it. */
export function triggerOf(form: AutomationForm): Record<string, unknown> {
  const t: Record<string, unknown> = { provider: form.provider, event: form.event };
  if (form.provider === "schedule") {
    t.schedule = { cron: form.cron.trim() };
    return t;
  }
  const filter: Record<string, unknown> = {};
  if (form.provider === "webhook") {
    filter.webhook_ids = [form.webhook];
    if (form.payload.trim()) filter.payload = parseDocument(form.payload).toJS();
  } else {
    for (const k of listKeys(form.provider, form.event)) {
      const v = splitList(form.filters[k]);
      if (v.length) filter[k] = v;
    }
    if (form.skipBots && CATALOG[form.provider].events[form.event]?.includes("skip_bots")) filter.skip_bots = true;
  }
  if (Object.keys(filter).length) t.filter = filter;
  return t;
}

/** Problems the form can tell before ofrd checks the factory. */
export function automationProblems(form: AutomationForm, isNew: boolean): string[] {
  const out: string[] = [];
  if (isNew) {
    const p = nameProblem(form.name);
    if (p) out.push(p);
  }
  if (form.targetKind !== "foreman" && !form.targetName) out.push(`Pick the ${form.targetKind} it starts.`);
  if (form.provider === "schedule" && !form.cron.trim()) out.push("A schedule needs a cron expression.");
  if (form.provider === "webhook" && !form.webhook) out.push("Pick the webhook it listens to.");
  if (form.payload.trim()) {
    const doc = parseDocument(form.payload);
    if (doc.errors.length) out.push(`The payload filter is not YAML: ${doc.errors[0].message}`);
    else if (!isMap(doc.contents)) out.push("The payload filter is a map of field to values.");
  }
  if (!form.prompt.trim()) out.push("The prompt is empty.");
  return out;
}

/**
 * The automation file for the form. Given the file as it is, only the keys the
 * form owns change; other keys (model, runner, secrets…) and comments stay.
 * With `keepTriggers`, the triggers are left as they are.
 */
export function writeAutomation(form: AutomationForm, original?: string, keepTriggers = false): string {
  const doc = docOf(original ? splitFrontMatter(original).front : "");
  setOrDelete(doc, "displayName", form.displayName.trim() || undefined);
  if (form.enabled) doc.delete("enabled");
  else doc.set("enabled", false);
  setOrDelete(doc, "worker", form.targetKind === "worker" ? form.targetName : undefined);
  setOrDelete(doc, "stage", form.targetKind === "stage" ? form.targetName : undefined);
  if (!keepTriggers) doc.set("triggers", [triggerOf(form)]);
  return joinFrontMatter(doc, form.prompt.trim() + "\n");
}

/** Flip `enabled` in an automation file, leaving the rest as it is. */
export function setAutomationEnabled(text: string, enabled: boolean): string {
  const { front, body } = splitFrontMatter(text);
  const doc = docOf(front);
  if (enabled) doc.delete("enabled");
  else doc.set("enabled", false);
  return joinFrontMatter(doc, body);
}

// ---------------------------------------------------------------------------
// factory.yaml: integrations and secrets.

/** The list at `key`, made when missing: flow style (`[a, b]`) or block. */
function seqOf(doc: Document, key: string, flow: boolean): YAMLSeq {
  const cur = doc.get(key, true);
  if (isSeq(cur)) return cur;
  const seq = doc.createNode([]) as YAMLSeq;
  seq.flow = flow;
  doc.set(key, seq);
  return seq;
}

/** Declare secret names in factory.yaml, keeping the ones already there. */
export function declareSecrets(text: string, names: string[]): string {
  const doc = docOf(text);
  const seq = seqOf(doc, "secrets", true);
  const have = new Set((seq.toJSON() as unknown[]).map(String));
  for (const n of names)
    if (!have.has(n)) {
      seq.add(n);
      have.add(n);
    }
  return doc.toString();
}

export function integrations(manifest: Record<string, unknown> | undefined): string[] {
  const list = manifest?.integrations;
  return Array.isArray(list) ? list.map((i) => String((i as { type?: unknown })?.type ?? "")).filter(Boolean) : [];
}

/** Add `{type}` to `integrations`, with the secrets it needs. */
export function addIntegration(text: string, type: string, secrets: string[]): string {
  const doc = docOf(text);
  const seq = seqOf(doc, "integrations", false);
  const have = (seq.toJSON() as { type?: string }[]).some((i) => i?.type === type);
  if (!have) seq.add(doc.createNode({ type }));
  return declareSecrets(doc.toString(), secrets);
}

/** Remove `{type}` from `integrations`. Its secrets stay declared. */
export function removeIntegration(text: string, type: string): string {
  const doc = docOf(text);
  const seq = doc.get("integrations", true);
  if (isSeq(seq)) {
    seq.items = seq.items.filter((i) => !(isMap(i) && i.get("type") === type));
    if (seq.items.length === 0) doc.delete("integrations");
  }
  return doc.toString();
}

// ---------------------------------------------------------------------------
// Custom webhooks: webhooks/<name>.yaml (§5.6).

export type AuthMode = "token" | "url-token" | "signature";

export interface WebhookForm {
  name: string;
  authMode: AuthMode;
  signatureScheme: string;
  secretName: string;
  deliveryIdHeader: string;
  enabled: boolean;
}

export const webhookPath = (name: string) => `webhooks/${name}.yaml`;

export function emptyWebhook(): WebhookForm {
  return { name: "", authMode: "token", signatureScheme: "", secretName: "", deliveryIdHeader: "", enabled: true };
}

export function readWebhook(name: string, text: string): WebhookForm {
  const w = (docOf(text).toJS() ?? {}) as Record<string, unknown>;
  return {
    name,
    authMode: (w.authMode as AuthMode) ?? "token",
    signatureScheme: String(w.signatureScheme ?? ""),
    secretName: String(w.secretName ?? ""),
    deliveryIdHeader: String(w.deliveryIdHeader ?? ""),
    enabled: w.enabled !== false,
  };
}

export function writeWebhook(form: WebhookForm, original?: string): string {
  const doc = docOf(original ?? "");
  setOrDelete(doc, "authMode", form.authMode === "token" && !doc.has("authMode") ? undefined : form.authMode);
  setOrDelete(doc, "signatureScheme", form.authMode === "signature" ? form.signatureScheme : undefined);
  doc.set("secretName", form.secretName.trim());
  setOrDelete(doc, "deliveryIdHeader", form.deliveryIdHeader.trim() || undefined);
  if (form.enabled) doc.delete("enabled");
  else doc.set("enabled", false);
  return doc.toString();
}

export function webhookProblems(form: WebhookForm, isNew: boolean): string[] {
  const out: string[] = [];
  if (isNew) {
    const p = nameProblem(form.name);
    if (p) out.push(p);
  }
  if (!/^[A-Z_][A-Z0-9_]*$/.test(form.secretName.trim()))
    out.push("The secret name is an environment variable name, such as CI_WEBHOOK_SECRET.");
  if (form.authMode === "signature" && !form.signatureScheme) out.push("Pick the signature scheme the sender uses.");
  return out;
}
