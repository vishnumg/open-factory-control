// This browser's connection to ofrd, and what ofrd reports about itself.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { notifyEnabled, notifyKinds, notifySupported, setNotify, setNotifyKind, type NotifyKind } from "../notify";
import { useConnection } from "../connection";
import { Connect } from "./Connect";
import { useSystem } from "../setup";

export function Settings() {
  const { client, disconnect } = useConnection();
  const [notify, setNotifyState] = useState(notifyEnabled);
  const [kinds, setKinds] = useState(notifyKinds);
  const version = useQuery({ queryKey: ["version"], queryFn: () => client!.version(), enabled: !!client });
  const system = useSystem();
  const telemetry = system.data?.telemetry;
  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>This browser's connection to ofrd.</p>
        </div>
      </div>
      <section className="card">
        <h2 style={{ margin: "0 0 8px", fontSize: 15 }}>ofrd</h2>
        {version.data ? (
          <dl className="facts" style={{ margin: 0 }}>
            <dt>Version</dt>
            <dd>{version.data.version}</dd>
            <dt>API</dt>
            <dd>{version.data.api}</dd>
            <dt>Spec</dt>
            <dd>{version.data.specVersion}</dd>
          </dl>
        ) : (
          <p className="muted">{version.isError ? "ofrd is not answering." : "Checking…"}</p>
        )}
        <p className="hint" style={{ marginBottom: 0 }}>
          ofrd's own settings live in <code>~/.config/ofr/ofrd.toml</code>. Change them there, then run{" "}
          <code>ofrd-service restart</code> (<code>ofrd-service status</code> and <code>ofrd-service logs</code> show how
          it is doing). Waiting tasks survive a restart.
        </p>
      </section>
      <section className="card">
        <h2 style={{ margin: "0 0 8px", fontSize: 15 }}>Traces</h2>
        {!system.data ? (
          <p className="muted" style={{ margin: 0 }}>
            {system.isError ? "ofrd is not answering." : "Checking…"}
          </p>
        ) : telemetry?.type === "langfuse" ? (
          <>
            <p style={{ margin: "0 0 6px" }}>
              <span className="badge state-succeeded">On</span> Every task goes to Langfuse at{" "}
              <a href={telemetry.url} target="_blank" rel="noreferrer">
                {telemetry.url}
              </a>{" "}
              as a trace, and every scorer's verdict as a score on it.
            </p>
            <p className="hint" style={{ margin: 0 }}>
              Langfuse's keys are <code>LANGFUSE_PUBLIC_KEY</code> and <code>LANGFUSE_SECRET_KEY</code> in ofrd's
              environment; set them with <code>ofrd-service secret set NAME</code>.
            </p>
          </>
        ) : telemetry?.type === "otlp" ? (
          <p style={{ margin: 0 }}>
            <span className="badge state-succeeded">On</span> Every task goes as an OpenTelemetry trace to{" "}
            <code>{telemetry.endpoint}</code>. Scores stay in ofrd.
          </p>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            Off. To send every task to Langfuse as a trace, with scorers' verdicts as scores, add a{" "}
            <code>[langfuse]</code> section with its <code>url</code> to <code>ofrd.toml</code>, set{" "}
            <code>LANGFUSE_PUBLIC_KEY</code> and <code>LANGFUSE_SECRET_KEY</code>, then run{" "}
            <code>ofrd-service restart</code>.
          </p>
        )}
      </section>
      <section className="card">
        <h2 style={{ margin: "0 0 8px", fontSize: 15 }}>Notifications</h2>
        {notifySupported() ? (
          <div className="stack" style={{ gap: 6 }}>
            <label className="inline">
              <input
                type="checkbox"
                checked={notify}
                onChange={async (e) => setNotifyState(await setNotify(e.target.checked))}
              />{" "}
              Browser notifications while a control centre tab is open
            </label>
            {(
              [
                ["questions", "Gates and decisions"],
                ["failed", "A task failed"],
                ["finished", "A task finished"],
              ] as [NotifyKind, string][]
            ).map(([k, label]) => (
              <label key={k} className="inline" style={{ marginLeft: 22 }}>
                <input
                  type="checkbox"
                  disabled={!notify}
                  checked={kinds.has(k)}
                  onChange={(e) => setKinds(new Set(setNotifyKind(k, e.target.checked)))}
                />{" "}
                {label}
              </label>
            ))}
            <label className="inline muted" style={{ marginLeft: 22 }}>
              <input type="checkbox" disabled /> The foreman replied (your turn): once ofrd lets you reply to the foreman
            </label>
          </div>
        ) : (
          <p className="muted">This browser cannot show notifications.</p>
        )}
      </section>
      <section className="card">
        <Connect embedded />
        <button type="button" className="secondary" onClick={disconnect}>
          Disconnect
        </button>
      </section>
    </div>
  );
}
