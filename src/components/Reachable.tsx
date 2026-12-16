// A webhook address as senders must use it: the full URL from ofrd's
// ingress, or exactly what stops senders from reaching it.

import type { ReactNode } from "react";
import { reach, useSystem } from "../setup";
import { Commands, NoService, RESTART } from "./Commands";

export function IngressHelp({ problem }: { problem?: "off" | "local" }) {
  if (problem === "off")
    return (
      <div className="callout">
        ofrd is not listening for webhooks, and Slack and GitHub need a public HTTPS address that forwards to it. On a
        laptop, a tunnel gives one; this turns on the ingress, starts the tunnel and writes its address to{" "}
        <code>ofrd.toml</code>:
        <Commands lines={["ofr-tunnel start --apply", RESTART]} />
        On a server, put a reverse proxy in front instead, and set these in <code>ofrd.toml</code> before restarting:
        <pre>{`ingress_listen = "127.0.0.1:8088"\ningress_url = "https://<public address>"`}</pre>
        <NoService />
      </div>
    );
  if (problem === "local")
    return (
      <div className="callout">
        This address only works on ofrd's machine, so Slack and GitHub cannot reach it. On a laptop, a tunnel gives it a
        public address and writes it to <code>ofrd.toml</code>:
        <Commands lines={["ofr-tunnel start --apply", RESTART]} />
        On a server, set <code>ingress_url</code> in <code>ofrd.toml</code> to the reverse proxy's public HTTPS address,
        then run <code>{RESTART}</code>.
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
