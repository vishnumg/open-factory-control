// This browser's settings: where ofrd is, your name, notifications. ofrd's
// own settings stay in ofrd.toml; this page only shows what it reports.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Client } from "../api/client";
import { useConnection } from "../connection";
import { notifyEnabled, notifySupported, setNotify } from "../notify";
import { ErrorText } from "../components/bits";

export function Settings() {
  const { settings, save, disconnect, client } = useConnection();
  const [host, setHost] = useState(settings?.host ?? "");
  const [token, setToken] = useState(settings?.token ?? "");
  const [name, setName] = useState(settings?.name ?? "");
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notify, setNotifyState] = useState(notifyEnabled);
  const version = useQuery({ queryKey: ["version"], queryFn: () => client!.version(), enabled: !!client });

  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>Kept in this browser. ofrd's own settings live in ofrd.toml.</p>
        </div>
      </div>

      <section className="card">
        <h2>Connection</h2>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setChecking(true);
            setError(null);
            setSaved(false);
            const s = { host: host.trim(), token: token.trim(), name: name.trim() };
            try {
              await new Client(s).version();
              save(s);
              setSaved(true);
            } catch (err) {
              setError(err);
            } finally {
              setChecking(false);
            }
          }}
        >
          <label>
            Address
            <input placeholder="http://127.0.0.1:7420" value={host} onChange={(e) => setHost(e.target.value)} />
          </label>
          <label>
            Token
            <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
          </label>
          <label>
            Your name <span className="muted">(recorded with your answers and fired automations)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <ErrorText error={error} />
          {saved && <p className="muted">Saved.</p>}
          <div className="row">
            <button type="submit" disabled={checking}>
              {checking ? "Checking…" : "Save"}
            </button>
            <button type="button" className="danger" onClick={disconnect}>
              Disconnect
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <h2>Notifications</h2>
        {notifySupported() ? (
          <label className="inline">
            <input
              type="checkbox"
              checked={notify}
              onChange={async (e) => {
                setNotifyState(await setNotify(e.target.checked));
              }}
            />{" "}
            Tell me when a task waits on me or fails, while this tab is open
          </label>
        ) : (
          <p className="muted">This browser cannot show notifications.</p>
        )}
      </section>

      <section className="card">
        <h2>ofrd</h2>
        <ErrorText error={version.error} />
        {version.data && (
          <dl className="kv">
            <dt>Version</dt>
            <dd>{version.data.version}</dd>
            <dt>API</dt>
            <dd>{version.data.api}</dd>
            <dt>Spec</dt>
            <dd>Open Factory Spec {version.data.specVersion}</dd>
            <dt>Address</dt>
            <dd>{settings?.host || "this page's origin"}</dd>
          </dl>
        )}
      </section>
    </div>
  );
}
