// Intent checks: each walks one thing a person comes to the control centre
// to do, from a fresh ofrd, until the real outcome happens (a task runs, a
// Slack mention starts one). Everything is done in the UI except setting
// secret values: ofr only reads secrets, so for each one the UI must say it is
// missing with the commands to set it, then the check runs them (ofr's
// scripts/ofrd-service, so OFR_SRC must have it) and restarts ofrd, as a
// person would. Events that Slack and GitHub would send are
// delivered to ofrd's ingress, signed with those secrets.
//
//   e2e/start.sh                 # fresh ofrd + Vite
//   node e2e/intents.cjs         # all intents, in order
//   node e2e/intents.cjs slack   # one intent (later ones need earlier ones)
//
// Needs Playwright (`require("playwright")`) and Docker for ofrd's runs.

const crypto = require("node:crypto");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");

const UI = process.env.E2E_UI ?? "http://127.0.0.1:5175";
const INGRESS = process.env.E2E_INGRESS ?? "http://127.0.0.1:8099";
const DIR = process.env.E2E_DIR ?? "/tmp/ofr-e2e";
const SRC = process.env.OFR_SRC ?? `${__dirname}/../../open-factory-runtime`;
const SHOTS = process.env.E2E_SHOTS ?? `${DIR}/shots`;
const FACTORY = "demo";
const TIMEOUT = 90_000;

async function api(path, init) {
  const r = await fetch(`${UI}${path}`, init);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

async function until(what, fn, ms = TIMEOUT) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function post(path, body, headers) {
  const r = await fetch(`${INGRESS}${path}`, { method: "POST", body, headers: { "content-type": "application/json", ...headers } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest("hex");

function slackHeaders(secret, body) {
  const ts = String(Math.floor(Date.now() / 1000));
  return { "x-slack-request-timestamp": ts, "x-slack-signature": `v0=${hmac(secret, `v0:${ts}:${body}`)}` };
}

/** Wait until a task's first turn is over: it answered (your turn) or finished. Errors fail the check. */
async function ran(id) {
  const t = await until(`task ${id} to run`, async () => {
    const t = await api(`/v1/tasks/${id}`);
    return ["BLOCKED", "SUCCEEDED", "FAILED", "ERROR", "CANCELLED"].includes(t.state) ? t : undefined;
  });
  if (t.state !== "BLOCKED" && t.state !== "SUCCEEDED")
    throw new Error(`task ${id} ended ${t.state}: ${t.runs?.[0]?.reason ?? t.runs?.[0]?.result ?? ""}`);
  return t;
}

/** The task a delivery started, once it has run. */
async function startedTask(source, after) {
  const d = await until(`a delivery to ${source} that started a task`, async () => {
    const list = await api(`/v1/factories/${FACTORY}/deliveries?limit=50`);
    return list.find((x) => x.source === source && x.receivedAt >= after && x.started?.length);
  });
  return ran(d.started[0].task);
}

/**
 * Give ofrd a secret the way a person does once the UI says it is missing: the
 * page must show it missing with the commands to set it, then the person runs
 * ofr's own `ofrd-service secret set` (into this run's secrets file) and
 * restarts ofrd, and the page must show it set.
 * `value` undefined takes the value the page suggested (webhook secrets).
 */
async function provide(page, name, value) {
  const field = page.locator(".secret-field", { has: page.locator("code", { hasText: new RegExp(`^${name}$`) }) }).first();
  await field.getByText("missing").waitFor();
  if (value === undefined) {
    await field.getByRole("button", { name: "suggest a random value" }).click();
    const shown = await field.locator(".commands pre").innerText();
    value = shown.match(new RegExp(`ofrd-service secret set ${name} '([^']+)'`))[1];
  } else {
    const shown = await field.locator(".commands pre").innerText();
    if (!shown.includes(`ofrd-service secret set ${name}\n`) || !shown.includes("ofrd-service restart"))
      throw new Error(`the commands for ${name} are not shown: ${shown}`);
  }
  // Fed on stdin, as when the script asks for it.
  execFileSync(`${SRC}/scripts/ofrd-service`, ["secret", "set", name], {
    input: `${value}\n`,
    env: { ...process.env, OFRD_ENV_FILE: `${DIR}/secrets.env` },
    stdio: ["pipe", "ignore", "inherit"],
  });
  // ofrd-service restart needs systemd; ofrd.sh restarts this run's ofrd the same way.
  execFileSync(`${__dirname}/ofrd.sh`, { stdio: "inherit" });
  // The Slack app's secrets are ofrd's own; the rest are the factory's.
  const statuses = async () =>
    name.startsWith("SLACK_") ? (await api("/v1/slack")).secrets : await api(`/v1/factories/${FACTORY}/secrets`);
  await until(`${name} to be set`, async () => (await statuses()).find((s) => s.name === name)?.set);
  await page.reload();
  await page
    .locator(".secret-field", { has: page.locator("code", { hasText: new RegExp(`^${name}$`) }) })
    .first()
    .getByText("set", { exact: true })
    .waitFor();
  return value;
}

async function newAutomation(page, { name, provider, event, webhook, prompt }) {
  await page.goto(`${UI}/automations/new?factory=${FACTORY}&provider=${provider}`);
  await page.getByPlaceholder("nightly-deps").fill(name);
  const select = (label) => page.locator("label", { hasText: new RegExp(`^${label}`) }).locator("select");
  if (event) await select("Event").selectOption(event);
  if (webhook) await select("Webhook").selectOption(webhook);
  await page.getByPlaceholder(/What the task should do/).fill(prompt);
  await page.getByRole("button", { name: "Create automation" }).click();
  await until(`automation ${name}`, async () =>
    (await api(`/v1/factories/${FACTORY}/automations`)).some((a) => a.name === name),
  );
}

/** Browse the folder picker from the root down to `path`. */
async function pickFolder(page, path) {
  const picker = page.getByRole("group", { name: "Pick a folder on ofrd's machine" });
  await picker.locator(".folder-crumbs button, .folder-crumbs strong", { hasText: /^\/$/ }).first().click();
  for (const part of path.split("/").filter(Boolean)) {
    await picker.locator(".folder-list button", { hasText: new RegExp(`^${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(factory)?$`) }).click();
    await picker.locator(".folder-crumbs strong", { hasText: part }).waitFor();
  }
}

const INTENTS = {
  /** A. Run a first task in a factory: add it, give it a Claude login, start a task, see the answer. */
  async "first-task"(page) {
    await page.goto(`${UI}/factories`);
    await page.getByRole("button", { name: "Choose a folder…" }).click();
    await pickFolder(page, `${DIR}/factories/${FACTORY}`);
    await page.getByRole("button", { name: "Add this factory" }).click();
    await until("the factory", async () => (await api("/v1/factories")).some((f) => f.name === FACTORY));

    await page.goto(`${UI}/`);
    await page.getByRole("region", { name: "Setup needed" }).waitFor();
    const setup = page.getByRole("region", { name: "Setup needed" });
    await setup.locator(".commands pre", { hasText: "ofrd-service secret set CLAUDE_CODE_OAUTH_TOKEN" }).waitFor();
    fs.appendFileSync(`${DIR}/secrets.env`, "CLAUDE_CODE_OAUTH_TOKEN='stub-login-from-env'\n");
    execFileSync(`${__dirname}/ofrd.sh`, { stdio: "inherit" });
    await page.reload();
    await page.getByRole("heading", { name: "Home" }).waitFor();
    await until("Setup needed to go", async () => (await setup.count()) === 0);

    await page.goto(`${UI}/new`);
    // The stub harness prints the login's shape, which shows the value set above reached the run.
    await page.getByLabel("Message").fill("env-shape: CLAUDE_CODE_OAUTH_TOKEN");
    await page.getByRole("button", { name: "Start" }).click();
    await page.waitForURL(/\/tasks\//);
    await ran(page.url().split("/tasks/")[1]);
    await page.locator(".bubble-agent", { hasText: "CLAUDE_CODE_OAUTH_TOKEN has 19 chars, ends env" }).first().waitFor({ timeout: TIMEOUT });
  },

  /** B. Connect Slack so a mention starts a task, using only the Slack page: one app for every factory. */
  async slack(page) {
    await page.goto(`${UI}/integrations`);
    await page.getByRole("link", { name: "Set up Slack" }).click();
    await page.waitForURL(/\/integrations\/slack$/);
    const link = await page.getByRole("link", { name: "Create the app in Slack" }).getAttribute("href");
    if (!link.startsWith("https://api.slack.com/apps?new_app=1&manifest_json=")) throw new Error(`app link: ${link}`);
    const url = await page.locator("code", { hasText: "/hooks/slack" }).first().innerText();
    if (!url.startsWith("https://")) throw new Error(`the request URL is not public: ${url}`);

    const signing = await provide(page, "SLACK_SIGNING_SECRET", "slack-signing-secret-e2e");
    await provide(page, "SLACK_BOT_TOKEN", "xoxb-e2e-bot-token");

    // Slack checks the request URL when it is saved (step 4).
    const check = JSON.stringify({ type: "url_verification", challenge: "c-123", token: "t" });
    const r = await post("/hooks/slack", check, slackHeaders(signing, check));
    if (r.body.challenge !== "c-123") throw new Error(`URL check: ${r.status} ${JSON.stringify(r.body)}`);
    await page.getByText("Slack checked the address and ofrd answered").waitFor();

    // A channel id needs no lookup in Slack, which this check has no stand-in for.
    await page.getByLabel("Factory", { exact: true }).selectOption(FACTORY);
    await page.getByLabel("Channel", { exact: true }).fill("C_OPS");
    await page.getByRole("button", { name: "Mentions there start a task" }).click();
    await page.getByRole("cell", { name: "C_OPS" }).waitFor({ timeout: TIMEOUT });

    const after = new Date(Date.now() - 1000).toISOString();
    const event = JSON.stringify({
      type: "event_callback",
      team_id: "T1",
      api_app_id: "A1",
      event_id: `Ev${Date.now()}`,
      event_time: Math.floor(Date.now() / 1000),
      authorizations: [{ user_id: "U_BOT", is_bot: true }],
      event: { type: "app_mention", user: "U_DANA", channel: "C_OPS", ts: "100.1", event_ts: "100.1", text: "<@U_BOT> say: hi from slack" },
    });
    const m = await post("/hooks/slack", event, slackHeaders(signing, event));
    if (m.status !== 200) throw new Error(`mention: ${m.status} ${JSON.stringify(m.body)}`);
    await startedTask("slack", after);
    await page.getByText("Slack works: the last event arrived").waitFor({ timeout: TIMEOUT });
  },

  /** C. GitHub events: an automation, a generated webhook secret, a signed issue event. */
  async github(page) {
    await newAutomation(page, { name: "gh-issues", provider: "github", event: "issue_created", prompt: "say: an issue arrived" });
    await page.goto(`${UI}/integrations`);
    const secret = await provide(page, "GITHUB_WEBHOOK_SECRET");
    const url = await page.locator("code", { hasText: "/hooks/demo/forges/github" }).first().innerText();
    if (!url.startsWith("https://")) throw new Error(`payload URL is not public: ${url}`);

    const after = new Date(Date.now() - 1000).toISOString();
    const body = JSON.stringify({
      action: "opened",
      issue: { number: 1, title: "Crash", user: { login: "dana" }, labels: [] },
      repository: { full_name: "acme/app" },
      sender: { login: "dana", type: "User" },
    });
    const r = await post(`/hooks/${FACTORY}/forges/github`, body, {
      "x-github-event": "issues",
      "x-github-delivery": crypto.randomUUID(),
      "x-hub-signature-256": `sha256=${hmac(secret, body)}`,
    });
    if (r.status !== 202) throw new Error(`GitHub event: ${r.status} ${JSON.stringify(r.body)}`);
    await startedTask("forges/github", after);
  },

  /** D. A custom webhook: add it, generate its token, point an automation at it, POST. */
  async webhook(page) {
    await page.goto(`${UI}/integrations`);
    await page.getByRole("button", { name: "Add webhook" }).click();
    await page.getByPlaceholder("ci-alerts").fill("ci");
    await page.getByPlaceholder("CI_WEBHOOK_SECRET").fill("CI_WEBHOOK_SECRET");
    await page.getByRole("button", { name: "Add webhook" }).last().click();
    await page.locator("code", { hasText: /^CI_WEBHOOK_SECRET$/ }).first().waitFor({ timeout: TIMEOUT });
    const token = await provide(page, "CI_WEBHOOK_SECRET");
    await newAutomation(page, { name: "ci-failed", provider: "webhook", webhook: "ci", prompt: "say: CI said something" });

    const after = new Date(Date.now() - 1000).toISOString();
    const r = await post(`/hooks/${FACTORY}/webhooks/ci`, JSON.stringify({ status: "failed" }), { authorization: `Bearer ${token}` });
    if (r.status !== 202) throw new Error(`webhook: ${r.status} ${JSON.stringify(r.body)}`);
    await startedTask("webhooks/ci", after);
  },

  /** E. A schedule: create it and fire it now to see what it starts. */
  async schedule(page) {
    await newAutomation(page, { name: "nightly", provider: "schedule", prompt: "say: nightly run" });
    await page.goto(`${UI}/automations?factory=${FACTORY}`);
    await page.locator("tr", { hasText: "nightly" }).getByRole("button", { name: "Fire now" }).click();
    const link = page.locator("tr", { hasText: "nightly" }).locator("a[href*='/tasks/']");
    await link.waitFor();
    await ran((await link.getAttribute("href")).split("/tasks/")[1]);
  },
};

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const only = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // A 404 is how the UI learns a file does not exist yet; anything else is a bug.
  page.on("console", (m) => m.type() === "error" && !/status of 404/.test(m.text()) && errors.push(m.text()));
  page.setDefaultTimeout(20_000);
  // Connect as the dev server does: this origin, proxied to ofrd's socket.
  await page.goto(`${UI}/`);
  await page.getByLabel("Your name").fill("e2e");
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("navigation", { name: "Main" }).waitFor();
  let failed = 0;
  for (const [name, run] of Object.entries(INTENTS)) {
    if (only.length && !only.includes(name)) continue;
    const t = Date.now();
    try {
      await run(page);
      console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}: ${e.message}`);
    }
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  }
  if (errors.length) console.log(`browser errors:\n  ${errors.join("\n  ")}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
