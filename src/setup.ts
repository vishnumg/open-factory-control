// What setup flows share: ofrd's outside address, setting secrets, and the
// Slack app manifest. A setup step is done only when ofrd says so (a secret
// is set, a delivery arrived), never because the UI wrote a file.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useClient } from "./connection";
import type { SecretStatus, SystemView } from "./api/types";

export function useSystem() {
  const client = useClient();
  return useQuery({ queryKey: ["system"], queryFn: () => client.system(), staleTime: 60_000 });
}

/** Store (`value`) or remove (`undefined`) a factory's secret. */
export function useSetSecret(factory: string) {
  const client = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, value }: { name: string; value?: string }) =>
      value === undefined ? client.removeSecret(factory, name) : client.setSecret(factory, name, value),
    onSettled: () => qc.invalidateQueries({ queryKey: ["secrets"] }),
  });
}

/** Where a webhook path is reached from outside, and what stops senders reaching it. */
export interface Reach {
  url?: string;
  problem?: "off" | "local";
}

export function reach(system: SystemView | undefined, path: string): Reach {
  if (!system?.ingressUrl) return { problem: system ? "off" : undefined };
  const url = `${system.ingressUrl.replace(/\/+$/, "")}${path}`;
  return { url, problem: system.ingressLocalOnly ? "local" : undefined };
}

/** A random secret for a sender that lets us choose it (webhook signing keys). */
export function randomSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The Claude login: any one of the harness's login secrets. */
export function loginOf(secrets: SecretStatus[]): { needed: boolean; set?: SecretStatus } {
  const logins = secrets.filter((s) => s.role === "harnessLogin");
  return { needed: logins.length > 0, set: logins.find((s) => s.set) };
}

/** Declared secrets with no value: runs that need them end in ERROR. */
export function missingDeclared(secrets: SecretStatus[]): SecretStatus[] {
  return secrets.filter((s) => (s.role ?? "declared") === "declared" && !s.set);
}

// ---------------------------------------------------------------------------
// Slack

export const SLACK_SCOPES = [
  "app_mentions:read",
  "channels:history",
  "channels:read",
  "groups:history",
  "groups:read",
  "im:history",
  "mpim:history",
  "chat:write",
  "reactions:read",
  "reactions:write",
  "users:read",
  "users:read.email",
];

export const SLACK_EVENTS = [
  "app_mention",
  "message.channels",
  "message.groups",
  "message.im",
  "message.mpim",
  "reaction_added",
  "member_joined_channel",
];

/** The app's name in Slack: one app per factory, as Warp does. */
export const slackAppName = (factory: string) => `ofr ${factory}`.slice(0, 35);
/** The bot user's handle, what people type after @. */
export const slackBotName = (factory: string) => slackAppName(factory).replace(/\s+/g, "-").toLowerCase();

/**
 * The manifest for the factory's Slack app. Without `requestUrl` it has no
 * event subscriptions: Slack checks the request URL when it is saved, and
 * ofrd can only answer that check once it has the signing secret.
 */
export function slackManifest(factory: string, requestUrl?: string): Record<string, unknown> {
  const name = slackAppName(factory);
  const m: Record<string, unknown> = {
    display_information: { name, description: `Starts and follows tasks in the ofr factory ${factory}.` },
    features: { bot_user: { display_name: slackBotName(factory), always_online: true } },
    oauth_config: { scopes: { bot: SLACK_SCOPES } },
    settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
  };
  if (requestUrl)
    (m.settings as Record<string, unknown>).event_subscriptions = { request_url: requestUrl, bot_events: SLACK_EVENTS };
  return m;
}

/** Slack's "create an app from this manifest" link (docs.slack.dev, app manifests). */
export function slackCreateLink(factory: string): string {
  return `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(slackManifest(factory)))}`;
}

/** The automation that makes a mention start a task for the foreman. */
export const SLACK_MENTION_AUTOMATION = "slack-mention";
export const SLACK_MENTION_PROMPT =
  "Someone mentioned you in Slack. The message and its thread are in /ofr/event-payload.json. " +
  "Do what they ask; your replies are posted in the thread.";
