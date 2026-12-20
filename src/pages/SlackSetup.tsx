// Slack, end to end: one app serves every factory on this ofrd. The page
// walks from "no app" to "a mention started a task", each step checked with
// ofrd (`GET /v1/slack`: secrets set, Slack's URL check answered, an event
// arrived), then shows which factory listens in which channels and connects
// another factory to a channel of its own.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { ReactNode } from "react";
import { useClient } from "../connection";
import type { SlackListener, SlackView } from "../api/types";
import { Ago, Empty, ErrorText } from "../components/bits";
import { SecretField } from "../components/SecretField";
import { IngressHelp } from "../components/Reachable";
import { readIfAny, useChange } from "../factoryData";
import { addIntegration, automationPath, emptyAutomation, writeAutomation } from "../edit";
import {
  SLACK_APP_NAME,
  SLACK_EVENTS,
  SLACK_MENTION_AUTOMATION,
  SLACK_MENTION_PROMPT,
  SLACK_PATH,
  reach,
  slackCreateLink,
  useSystem,
} from "../setup";

const q = encodeURIComponent;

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

export function useSlack() {
  const client = useClient();
  return useQuery({ queryKey: ["slack"], queryFn: () => client.slack(), refetchInterval: 5000 });
}

/** Where a listener listens, in words. */
export function whereListening(l: SlackListener): string {
  const where = l.channels?.length ? l.channels.join(", ") : "every channel";
  return l.except?.length ? `${where} except ${l.except.join(", ")}` : where;
}

/** Slack has reached ofrd: it answered the URL check, or took an event (so the check passed before a restart). */
export function slackReached(s?: SlackView): boolean {
  return !!s && (!!s.urlCheckedAt || !!s.lastEventAt);
}

/** Slack's setup is done when both secrets are set and Slack has reached ofrd. */
export function slackReady(s?: SlackView): boolean {
  return !!s && s.secrets.every((x) => x.set) && slackReached(s);
}

/** Connect one factory: add the integration and a mention automation for one channel. */
function ConnectFactory({ factories, taken }: { factories: string[]; taken: SlackListener[] }) {
  const [factory, setFactory] = useState("");
  const [channel, setChannel] = useState("");
  const chosen = factory || factories[0] || "";
  const change = useChange(chosen);
  const name = channel.trim().replace(/^#/, "");
  // A channel id (from the channel's details in Slack) is used as it is; a name is looked up when the factory is added.
  const isId = /^[CG][A-Z0-9_]+$/.test(name);
  const shown = isId ? name : `#${name}`;
  const clash = taken.find((l) => l.factory !== chosen && (!l.channels?.length || l.channels.includes(shown)));
  if (!factories.length) return null;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name) return;
        change.mutate({
          build: async (c) => {
            const m = await c.factoryFile(chosen, "factory.yaml");
            const p = automationPath(SLACK_MENTION_AUTOMATION);
            const cur = await readIfAny(c, chosen, p);
            const form = {
              ...emptyAutomation(),
              name: SLACK_MENTION_AUTOMATION,
              displayName: "Slack mention",
              provider: "slack" as const,
              event: "app_mention",
              filters: (isId ? { channel_ids: name } : { channels: `#${name}` }) as Record<string, string>,
              prompt: SLACK_MENTION_PROMPT,
            };
            const writes = [{ path: p, content: writeAutomation(form, cur?.content), base: cur?.sha256 }];
            const next = addIntegration(m.content, "slack", []);
            if (next !== m.content) writes.push({ path: "factory.yaml", content: next, base: m.sha256 });
            return { writes };
          },
        });
      }}
    >
      <div className="row">
        <label>
          Factory{" "}
          <select aria-label="Factory" value={chosen} onChange={(e) => setFactory(e.target.value)}>
            {factories.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label>
          Channel{" "}
          <input aria-label="Channel" placeholder="#software or C0123ABCD" value={channel} onChange={(e) => setChannel(e.target.value)} />
        </label>
        <button type="submit" disabled={change.isPending || !name || !!clash}>
          {change.isPending ? "Checking…" : "Mentions there start a task"}
        </button>
      </div>
      {clash ? (
        <p className="error">
          {clash.factory} already listens in {whereListening(clash)}. Each channel's mentions go to one factory: pick
          another channel.
        </p>
      ) : (
        <p className="hint">
          Adds Slack to the factory and the automation <code>{SLACK_MENTION_AUTOMATION}</code>: a mention of @
          {SLACK_APP_NAME} in that channel starts a task for its foreman, which answers in the thread. The app must be in the
          channel.
        </p>
      )}
      <ErrorText error={change.error} />
    </form>
  );
}

export function SlackSetup() {
  const client = useClient();
  const slack = useSlack();
  const system = useSystem();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const s = slack.data;
  const r = reach(system.data, SLACK_PATH);
  const reachable = !!r.url && !r.problem;
  const secretsSet = !!s && s.secrets.every((x) => x.set);
  const listeners = s?.listeners ?? [];
  const names = (factories.data ?? []).map((f) => f.name);

  if (slack.error) return <ErrorText error={slack.error} />;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="muted">
            <Link to="/integrations">Integrations</Link> › Slack
          </div>
          <h1>Slack</h1>
          <p>
            One Slack app, @{SLACK_APP_NAME}, serves every factory. A mention in a channel starts a task in the factory
            that listens there; the task answers in the thread, and replies there answer its questions. Other messages are
            ignored. Each step is checked with ofrd.
          </p>
        </div>
      </div>
      <ol className="steps">
        <Step n={1} done={reachable} title="Give Slack an address it can reach">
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

        <Step n={2} done={secretsSet} title="Create the Slack app">
          <p>
            Once per ofrd, not per factory. Opens Slack with the app filled in (@{SLACK_APP_NAME}, its permissions and bot
            user). Pick your workspace, choose <b>Create</b>, then <b>Install to Workspace</b>.
          </p>
          <a className="button" href={slackCreateLink()} target="_blank" rel="noreferrer">
            Create the app in Slack
          </a>
        </Step>

        <Step n={3} done={secretsSet} title="Give ofrd the app's two secrets">
          <SecretField
            name="SLACK_SIGNING_SECRET"
            factory=""
            status={s?.secrets.find((x) => x.name === "SLACK_SIGNING_SECRET")}
            label="Basic Information › App Credentials › Signing Secret"
          />
          <SecretField
            name="SLACK_BOT_TOKEN"
            factory=""
            status={s?.secrets.find((x) => x.name === "SLACK_BOT_TOKEN")}
            label="OAuth & Permissions › Bot User OAuth Token"
            example="xoxb-…"
          />
          <p className="hint">These are ofrd's own secrets, shared by every factory. Factories don't declare them.</p>
        </Step>

        <Step n={4} done={slackReached(s)} title="Turn on events">
          <p>
            In the app's <b>Event Subscriptions</b>, turn on <b>Enable Events</b> and paste the address from step 1 as the
            Request URL. Then under <b>Subscribe to bot events</b> add{" "}
            {SLACK_EVENTS.map((e, i) => (
              <span key={e}>
                {i ? ", " : ""}
                <code>{e}</code>
              </span>
            ))}
            , and save. The message events let replies reach their tasks; messages that aren't for a task are dropped.
          </p>
          {s?.urlCheckedAt ? (
            <p className="secret-set">
              Slack checked the address and ofrd answered <Ago time={s.urlCheckedAt} />.
            </p>
          ) : s?.lastEventAt ? (
            <p className="secret-set">Slack is sending events.</p>
          ) : (
            <p className="muted">
              {reachable && secretsSet ? "Waiting for Slack's check…" : "Waiting for Slack's check (needs steps 1 and 3)."}{" "}
              ofrd only remembers it until it restarts; if the check passed earlier, a mention (step 6) confirms it.
            </p>
          )}
          {s?.lastRefusal && (
            <p className="error">
              ofrd refused a delivery <Ago time={s.lastRefusal.at} /> ({s.lastRefusal.status}): {s.lastRefusal.reason}
            </p>
          )}
        </Step>

        <Step n={5} done={listeners.length > 0} title="Choose which factory listens where">
          {listeners.length === 0 ? (
            <Empty>No factory listens to Slack yet.</Empty>
          ) : (
            <div className="table-box">
              <table>
                <thead>
                  <tr>
                    <th>Factory</th>
                    <th>Automation</th>
                    <th>Event</th>
                    <th>Channels</th>
                  </tr>
                </thead>
                <tbody>
                  {listeners.map((l) => (
                    <tr key={`${l.factory}/${l.automation}/${l.event}`}>
                      <td>
                        <Link to={`/factories/${q(l.factory)}`}>{l.factory}</Link>
                      </td>
                      <td>
                        <Link to={`/automations/${q(l.factory)}/${q(l.automation)}`}>{l.automation}</Link>
                      </td>
                      <td>
                        <code>{l.event}</code>
                      </td>
                      <td>{whereListening(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="hint">
            Each channel's mentions go to one factory; ofrd refuses a second factory in the same channel.
          </p>
          <ConnectFactory factories={names} taken={listeners} />
        </Step>

        <Step n={6} done={!!s?.lastEventAt} title="Invite the app and mention it">
          <p>
            In each listening channel, type <code>/invite @{SLACK_APP_NAME}</code>, then mention it with a request, for
            example <i>@{SLACK_APP_NAME} what can you do?</i>
          </p>
          {s?.lastEventAt ? (
            <p className="secret-set">
              Slack works: the last event arrived <Ago time={s.lastEventAt} />. A started task shows in{" "}
              <Link to="/tasks">Tasks</Link> and in its factory's deliveries.
            </p>
          ) : (
            <p className="muted">Waiting for a mention…</p>
          )}
        </Step>
      </ol>
    </div>
  );
}
