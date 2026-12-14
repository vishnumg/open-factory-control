// Where ofrd is, its token, and the name recorded with your answers.

import { useState } from "react";
import { Client } from "../api/client";
import { useConnection } from "../connection";
import { ErrorText } from "../components/bits";

export function Connect({ embedded = false }: { embedded?: boolean }) {
  const { settings, save } = useConnection();
  const [host, setHost] = useState(settings?.host ?? "");
  const [token, setToken] = useState(settings?.token ?? "");
  const [name, setName] = useState(settings?.name ?? "");
  const [error, setError] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);

  return (
    <div>
      {embedded ? <h2 style={{ margin: "0 0 8px", fontSize: 15 }}>Connection</h2> : <h1>Connect to ofrd</h1>}
      <p className="muted">
        Point the control centre at ofrd's TCP listener (<code>api_listen</code> in <code>ofrd.toml</code>), with this
        page's origin in <code>api_cors_origins</code>. Leave the address empty to use this page's own origin, as the
        dev server does.
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setChecking(true);
          setError(null);
          const s = { host: host.trim(), token: token.trim(), name: name.trim() };
          try {
            await new Client(s).version();
            save(s);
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
          Your name <span className="muted">(recorded with your answers)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <ErrorText error={error} />
        <button type="submit" disabled={checking}>
          {checking ? "Checking…" : embedded ? "Save and test" : "Connect"}
        </button>
      </form>
      <p className="muted">The address and token stay in this browser's local storage until you disconnect.</p>
    </div>
  );
}
