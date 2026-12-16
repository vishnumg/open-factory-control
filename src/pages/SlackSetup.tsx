// Connect Slack to one factory, end to end: from "no integration" to "a
// mention started a task". Each step is checked against what ofrd reports
// (secrets set, Slack's URL check arrived, a mention started a task), so the
// page shows the next thing to do until Slack actually works.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import type { ReactNode } from "react";
import { useClient } from "../connection";
import type { DeliveryView } from "../api/types";
import { Ago, ErrorText } from "../components/bits";
import { SecretField } from "../components/SecretField";
import { IngressHelp } from "../components/Reachable";
import { readIfAny, useChange, useConfig, useSecrets } from "../factoryData";
import { SLACK_SECRETS, addIntegration, automationPath, emptyAutomation, integrations, writeAutomation } from "../edit";
import {
  SLACK_EVENTS,
  SLACK_MENTION_AUTOMATION,
  SLACK_MENTION_PROMPT,
  reach,
  slackAppName,
  slackBotName,
  slackCreateLink,
  useSystem,
} from "../setup";

const q = encodeURIComponent;
const SOURCE = "integrations/slack";

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <li className={done ? "step done" : "step"}>
      <div className="step-head">
        <span className="step-mark" aria-label={done ? "done" : "to do"}>
          {done ? "✓" : n}
        </span>
        <h2>{title}</h2>
      </div>
      <div className="step-body">{children}</div>
    </li>
  );
}

/** Slack's signed URL check: ofrd answered it, so Slack saved the request URL. */
export const isUrlCheck = (d: DeliveryView) => d.note === "Slack's URL check" && d.outcome === "accepted";

export function SlackSetup() {
  const { factory = "" } = useParams();
  const client = useClient();
  const config = useConfig(factory);
  const secrets = useSecrets(factory);
  const system = useSystem();
  const automations = useQuery({ queryKey: ["automations", factory], queryFn: () => client.automations(factory) });
  const deliveries = useQuery({
    queryKey: ["deliveries", factory],
    queryFn: () => client.deliveries(factory, 50),
    refetchInterval: 3000,
  });
  const change = useChange(factory);
  const [since] = useState(() => new Date().toISOString());

  const connected = integrations(config.data?.manifest).includes("slack");
  const path = `/hooks/${factory}/${SOURCE}`;
  const r = reach(system.data, path);
  const reachable = !!r.url && !r.problem;
  const status = (n: string) => secrets.data?.find((s) => s.name === n);
  const secretsSet = SLACK_SECRETS.every((n) => status(n)?.set);
  const slackDeliveries = (deliveries.data ?? []).filter((d) => d.source === SOURCE);
  const urlChecked = slackDeliveries.some(isUrlCheck);
  const listening = (automations.data ?? []).filter((a) => a.enabled && a.triggers.some((t) => t.provider === "slack"));
  const events = slackDeliveries.filter((d) => !isUrlCheck(d));
  const started = events.find((d) => d.started?.length);
  const latest = events[0];
  const fresh = latest && latest.receivedAt >= since;

  if (config.error) return <ErrorText error={config.error} />;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="muted">
            <Link to="/integrations">Integrations</Link> › Slack
          </div>
          <h1>Connect Slack to {factory}</h1>
          <p>
            When this is done, mentioning the app in a channel starts a task in {factory}, its messages come back in the
            thread, and replies there answer its questions. Each step is checked with ofrd.
          </p>
        </div>
      </div>
      <ol className="steps">
        <Step n={1} done={connected} title="Add Slack to the factory">
          {connected ? (
            <p>
              factory.yaml has the slack integration and declares {SLACK_SECRETS.join(" and ")}.
            </p>
          ) : (
            <>
              <p>Adds the slack integration to factory.yaml and declares the two secrets it needs.</p>
              <button
                type="button"
                disabled={change.isPending || !config.data}
                onClick={() =>
                  change.mutate({
                    build: async (c) => {
                      const m = await c.factoryFile(factory, "factory.yaml");
                      return {
                        writes: [{ path: "factory.yaml", content: addIntegration(m.content, "slack", SLACK_SECRETS), base: m.sha256 }],
                      };
                    },
                  })
                }
              >
                Add Slack
              </button>
            </>
          )}
        </Step>

        <Step n={2} done={reachable} title="Give Slack an address it can reach">
          {r.url && (
            <p>
              Slack sends events to <code style={{ overflowWrap: "anywhere" }}>{r.url}</code>{" "}
              <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(r.url!)}>
                copy
              </button>
            </p>
          )}
          <IngressHelp problem={r.problem} />
          {!system.data && <ErrorText error={system.error} />}
        </Step>

        <Step n={3} done={secretsSet} title="Create the Slack app">
          <p>
            Opens Slack with this factory's app filled in ({slackAppName(factory)}, its permissions and bot user). Pick your
            workspace, choose <b>Create</b>, then <b>Install to Workspace</b>.
          </p>
          <a className="button" href={slackCreateLink(factory)} target="_blank" rel="noreferrer">
            Create the app in Slack
          </a>
        </Step>

        <Step n={4} done={secretsSet} title="Give ofrd the app's two secrets">
          <SecretField
            name="SLACK_SIGNING_SECRET"
            factory={factory}
            status={status("SLACK_SIGNING_SECRET")}
            label="Basic Information › App Credentials › Signing Secret"
          />
          <SecretField
            name="SLACK_BOT_TOKEN"
            factory={factory}
            status={status("SLACK_BOT_TOKEN")}
            label="OAuth & Permissions › Bot User OAuth Token"
            example="xoxb-…"
          />
          <p className="hint">
            {system.data?.secretStore
              ? "Copy each value from the app's settings into Infisical, where the lines above say. This page sees only whether each is set."
              : "Copy each value from the app's settings with the commands above (each asks for the value), then restart ofrd once. This page sees only whether each is set."}
          </p>
          {!connected && <p className="hint">Add Slack to the factory first (step 1).</p>}
        </Step>

        <Step n={5} done={urlChecked} title="Turn on events">
          <p>
            In the app's <b>Event Subscriptions</b>, turn on <b>Enable Events</b> and paste the address from step 2 as the
            Request URL. Slack checks it at once; ofrd answers with the signing secret from step 4. Then under{" "}
            <b>Subscribe to bot events</b> add {SLACK_EVENTS.map((e, i) => (
              <span key={e}>
                {i ? ", " : ""}
                <code>{e}</code>
              </span>
            ))}
            , and save. Slack may ask you to reinstall the app.
          </p>
          {urlChecked ? (
            <p className="secret-set">Slack checked the address and ofrd answered.</p>
          ) : (
            <p className="muted">Waiting for Slack's check{reachable && secretsSet ? "…" : " (needs steps 2 and 4)"}.</p>
          )}
        </Step>

        <Step n={6} done={listening.length > 0} title="Decide what a mention starts">
          {listening.length > 0 ? (
            <p>
              Listening:{" "}
              {listening.map((a, i) => (
                <span key={a.name}>
                  {i ? ", " : ""}
                  <Link to={`/automations/${q(factory)}/${q(a.name)}`}>{a.name}</Link>
                </span>
              ))}
              .
            </p>
          ) : (
            <>
              <p>
                The simplest: every mention starts a task for the foreman, which answers in the thread. You can narrow it
                to channels or people later.
              </p>
              <div className="row">
                <button
                  type="button"
                  disabled={change.isPending || !connected}
                  onClick={() =>
                    change.mutate({
                      build: async (c) => {
                        const p = automationPath(SLACK_MENTION_AUTOMATION);
                        const cur = await readIfAny(c, factory, p);
                        const form = {
                          ...emptyAutomation(),
                          name: SLACK_MENTION_AUTOMATION,
                          displayName: "Slack mention",
                          provider: "slack" as const,
                          event: "app_mention",
                          prompt: SLACK_MENTION_PROMPT,
                        };
                        return { writes: [{ path: p, content: writeAutomation(form, cur?.content), base: cur?.sha256 }] };
                      },
                    })
                  }
                >
                  Mentions start a foreman task
                </button>
                <Link to={`/automations/new?factory=${q(factory)}&provider=slack`}>Or write your own</Link>
              </div>
            </>
          )}
        </Step>

        <Step n={7} done={!!started} title="Invite the app and mention it">
          <p>
            In each channel it should listen in, type <code>/invite @{slackBotName(factory)}</code>, then mention it with a
            request, for example <i>@{slackBotName(factory)} what can you do?</i>
          </p>
          {latest ? (
            <p>
              {fresh ? "Just now" : "Last"}: <span className={`badge outcome-${latest.outcome}`}>{latest.status}</span>{" "}
              {latest.event ?? "event"} <Ago time={latest.receivedAt} />
              {latest.note && <span className="muted"> · {latest.note}</span>}
              {latest.started?.map((s) => (
                <span key={s.task}>
                  {" "}
                  · started <Link to={`/tasks/${s.task}`}>a task</Link> ({s.automation})
                </span>
              ))}
            </p>
          ) : (
            <p className="muted">Waiting for a mention…</p>
          )}
          {started && (
            <p className="secret-set">
              Slack works: a mention started <Link to={`/tasks/${started.started![0].task}`}>a task</Link>.
            </p>
          )}
        </Step>
      </ol>
      <ErrorText error={change.error} />
    </div>
  );
}
