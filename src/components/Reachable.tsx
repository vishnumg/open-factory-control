// A webhook address as senders must use it: the full URL from ofrd's
// ingress, or exactly what stops senders from reaching it.

import type { ReactNode } from "react";
import { reach, useSystem } from "../setup";

export function IngressHelp({ problem }: { problem?: "off" | "local" }) {
  if (problem === "off")
    return (
      <div className="callout">
        ofrd is not listening for webhooks. Add these lines to <code>ofrd.toml</code> and restart ofrd, with the public
        HTTPS address that forwards to it (a reverse proxy, or a tunnel such as{" "}
        <code>cloudflared tunnel --url http://127.0.0.1:8088</code>):
        <pre>{`ingress_listen = "127.0.0.1:8088"\ningress_url = "https://<public address>"`}</pre>
      </div>
    );
  if (problem === "local")
    return (
      <div className="callout">
        This address only works on ofrd's machine, so Slack and GitHub cannot reach it. Put a public HTTPS address in
        front of ofrd's ingress (a reverse proxy, or a tunnel such as{" "}
        <code>cloudflared tunnel --url http://127.0.0.1:8088</code>), set <code>ingress_url</code> in{" "}
        <code>ofrd.toml</code> to it, and restart ofrd.
      </div>
    );
  return null;
}

export function Address({ path, suffix, children }: { path: string; suffix?: string; children?: ReactNode }) {
  const system = useSystem();
  const r = reach(system.data, path);
  if (!r.url)
    return (
      <span className="muted" title={path}>
        {system.isLoading ? "…" : "Not reachable: ingress is off"}
      </span>
    );
  const url = r.url + (suffix ?? "");
  return (
    <>
      <code style={{ overflowWrap: "anywhere" }}>{url}</code>{" "}
      <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(url)}>
        copy
      </button>
      {r.problem === "local" && <div className="secret-missing" style={{ fontSize: 12 }}>only reachable on ofrd's machine</div>}
      {children}
    </>
  );
}
