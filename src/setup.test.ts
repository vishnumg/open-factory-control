import { describe, expect, it } from "vitest";
import { loginOf, missingDeclared, randomSecret, reach, slackCreateLink, slackManifest } from "./setup";

describe("reach", () => {
  it("joins the ingress URL and the path", () => {
    expect(reach({ ingressUrl: "https://ofr.example.com/" }, "/hooks/f/integrations/slack")).toEqual({
      url: "https://ofr.example.com/hooks/f/integrations/slack",
      problem: undefined,
    });
  });
  it("says when the ingress is off or only local", () => {
    expect(reach({}, "/x")).toEqual({ problem: "off" });
    expect(reach({ ingressUrl: "http://127.0.0.1:8088", ingressLocalOnly: true }, "/x").problem).toBe("local");
    expect(reach(undefined, "/x")).toEqual({ problem: undefined });
  });
});

describe("Slack manifest", () => {
  it("leaves events out until there is a request URL", () => {
    const m = slackManifest("ofr-dev") as { settings: Record<string, unknown>; display_information: { name: string } };
    expect(m.display_information.name).toBe("ofr ofr-dev");
    expect(m.settings.event_subscriptions).toBeUndefined();
    const withUrl = slackManifest("ofr-dev", "https://x/hooks/ofr-dev/integrations/slack") as typeof m;
    expect(withUrl.settings.event_subscriptions).toMatchObject({ request_url: "https://x/hooks/ofr-dev/integrations/slack" });
  });
  it("links to Slack's create-from-manifest page", () => {
    const link = slackCreateLink("ofr-dev");
    expect(link.startsWith("https://api.slack.com/apps?new_app=1&manifest_json=")).toBe(true);
    const json = JSON.parse(decodeURIComponent(link.split("manifest_json=")[1]));
    expect(json.oauth_config.scopes.bot).toContain("app_mentions:read");
  });
});

describe("setup checks", () => {
  it("needs any one login, and every declared secret", () => {
    const list = [
      { name: "A", set: false, role: "declared" as const },
      { name: "CLAUDE_CODE_OAUTH_TOKEN", set: false, role: "harnessLogin" as const },
      { name: "ANTHROPIC_API_KEY", set: true, source: "environment" as const, role: "harnessLogin" as const },
      { name: "GITHUB_TOKEN", set: false, role: "cloneToken" as const },
    ];
    expect(loginOf(list).set?.name).toBe("ANTHROPIC_API_KEY");
    expect(loginOf([]).needed).toBe(false);
    expect(missingDeclared(list).map((s) => s.name)).toEqual(["A"]);
  });
  it("generates 32 random bytes as hex", () => {
    const a = randomSecret();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(randomSecret()).not.toBe(a);
  });
});
