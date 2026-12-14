import { describe, expect, it } from "vitest";
import {
  addIntegration,
  declareSecrets,
  emptyAutomation,
  readAutomation,
  readWebhook,
  removeIntegration,
  setAutomationEnabled,
  splitFrontMatter,
  writeAutomation,
  writeWebhook,
  emptyWebhook,
} from "./edit";

const FILE = `---
# Runs every weekday.
displayName: Nightly deps
model: claude-sonnet-5-5
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "0 3 * * *"
---
Update the dependencies.
`;

describe("automations", () => {
  it("writes a new automation", () => {
    const f = emptyAutomation();
    Object.assign(f, {
      name: "triage",
      provider: "github",
      event: "issue_labeled",
      filters: { repos: "acme/app", labels: "bug, needs-triage" },
      skipBots: true,
      targetKind: "stage",
      targetName: "triage",
      prompt: "Triage the issue.",
    });
    expect(writeAutomation(f)).toBe(`---
stage: triage
triggers:
  - provider: github
    event: issue_labeled
    filter:
      repos:
        - acme/app
      labels:
        - bug
        - needs-triage
      skip_bots: true
---
Triage the issue.
`);
  });

  it("reads and rewrites, keeping other keys and comments", () => {
    const { form, simple } = readAutomation("nightly", FILE);
    expect(simple).toBe(true);
    expect(form.cron).toBe("0 3 * * *");
    expect(form.displayName).toBe("Nightly deps");
    form.cron = "0 4 * * *";
    form.targetKind = "worker";
    form.targetName = "implement";
    const out = writeAutomation(form, FILE);
    expect(out).toContain("# Runs every weekday.");
    expect(out).toContain("model: claude-sonnet-5-5");
    expect(out).toContain("cron: 0 4 * * *");
    expect(out).toContain("worker: implement");
    expect(out.endsWith("Update the dependencies.\n")).toBe(true);
  });

  it("flips enabled without touching the rest", () => {
    const off = setAutomationEnabled(FILE, false);
    expect(off).toContain("enabled: false");
    expect(splitFrontMatter(off).body).toBe("Update the dependencies.\n");
    expect(setAutomationEnabled(off, true)).not.toContain("enabled");
  });

  it("leaves triggers it cannot show", () => {
    const many = FILE.replace("---\nUpdate", "  - provider: schedule\n    event: cron_fired\n    schedule: {cron: '@daily'}\n---\nUpdate");
    const { form, simple } = readAutomation("n", many);
    expect(simple).toBe(false);
    form.prompt = "Changed.";
    const out = writeAutomation(form, many, true);
    expect(out).toContain("@daily");
    expect(out).toContain("0 3 * * *");
  });
});

describe("factory.yaml", () => {
  const M = `schemaVersion: "0.1"
name: demo
# Names only.
secrets: [GITHUB_TOKEN]
`;
  it("adds and removes an integration with its secrets", () => {
    const added = addIntegration(M, "slack", ["SLACK_SIGNING_SECRET", "SLACK_BOT_TOKEN"]);
    expect(added).toContain("# Names only.");
    expect(added).toContain("secrets: [ GITHUB_TOKEN, SLACK_SIGNING_SECRET, SLACK_BOT_TOKEN ]");
    expect(added).toMatch(/integrations:\n {2}- type: slack/);
    expect(addIntegration(added, "slack", [])).toBe(added);
    const removed = removeIntegration(added, "slack");
    expect(removed).not.toContain("integrations");
  });
  it("declares secrets once", () => {
    expect(declareSecrets("name: x\n", ["A", "A"])).toBe("name: x\nsecrets: [ A ]\n");
  });
});

describe("webhooks", () => {
  it("round-trips", () => {
    const f = { ...emptyWebhook(), name: "ci", authMode: "signature" as const, signatureScheme: "github", secretName: "CI_SECRET" };
    const text = writeWebhook(f);
    expect(text).toBe("authMode: signature\nsignatureScheme: github\nsecretName: CI_SECRET\n");
    expect(readWebhook("ci", text)).toEqual(f);
  });
});

import { stageOrder } from "./components/Blueprint";
import { usersOf } from "./pages/Secrets";

describe("blueprint", () => {
  it("orders stages along the main path", () => {
    const bp = {
      start: { to: "triage" },
      stages: {
        triage: { to: [{ stage: "implement" }, { stage: "handoff" }] },
        implement: { to: "review" },
        review: { to: [{ stage: "implement" }, { stage: "handoff" }] },
        handoff: { to: "end" },
        orphan: {},
      },
    };
    expect(stageOrder(bp)).toEqual(["triage", "implement", "review", "handoff", "orphan"]);
  });
});

describe("secrets", () => {
  it("names what uses a secret", () => {
    const config = {
      manifest: {},
      resolved: { name: "f", workers: { a: { worker: "a", secrets: ["GITHUB_TOKEN"] }, b: { worker: "b" } }, stages: {} },
    };
    expect(usersOf("GITHUB_TOKEN", config)).toEqual(["a"]);
    expect(usersOf("SLACK_BOT_TOKEN", config)).toEqual(["Slack"]);
  });
});
