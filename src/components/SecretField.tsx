// One secret: whether ofrd can read it, and when it can't, where to set it.
// ofr only reads secrets, so the control centre never sends or holds a value.
// Values go in ofrd's environment (ofrd-service's secrets file, then a
// restart) or, when ofrd.toml names one, in the Infisical folder ofrd reads
// (picked up within 15 seconds, no restart).

import { useState } from "react";
import type { SecretStatus, SecretStoreView } from "../api/types";
import { randomSecret, useSystem } from "../setup";
import { Commands, NoService, RESTART } from "./Commands";

export function SecretState({ s }: { s?: SecretStatus }) {
  if (s?.error)
    return (
      <span className="secret-missing" title={s.error}>
        unreadable
      </span>
    );
  if (!s?.set) return <span className="secret-missing">missing</span>;
  const from = s.source === "infisical" ? "Infisical" : "its environment";
  return (
    <span className="secret-set" title={`ofrd reads it from ${from}.`}>
      set
    </span>
  );
}

/**
 * The Infisical folder that holds a factory's secrets. ofrd's own secrets
 * (factory `""`, such as the Slack app's) are in the root when the path names
 * the factory.
 */
export function infisicalFolder(store: SecretStoreView, factory?: string): string {
  if (factory === "" && store.path.includes("{factory}")) return "/";
  return factory ? store.path.split("{factory}").join(factory) : store.path;
}

export function SecretField({
  name,
  status,
  label,
  example,
  generate,
  compact,
  notNeeded,
  factory,
}: {
  name: string;
  status?: SecretStatus;
  /** Where the value comes from, in the user's words, such as "Bot User OAuth Token". */
  label?: string;
  /** What a value looks like, for the line to paste, such as "xoxb-…". */
  example?: string;
  /** Offer a random value, for senders that take one (webhook signing keys). */
  generate?: boolean;
  compact?: boolean;
  /** Missing, but another value does its job (another Claude login is set). */
  notNeeded?: boolean;
  /** The factory whose runs read it, for a store with a folder per factory; `""` for ofrd's own. */
  factory?: string;
}) {
  const [suggested, setSuggested] = useState<string | undefined>();
  const store = useSystem().data?.secretStore;
  const set = suggested ? `ofrd-service secret set ${name} '${suggested}'` : `ofrd-service secret set ${name}`;
  return (
    <div className={compact ? "secret-field compact" : "secret-field"}>
      <div className="row" style={{ gap: 8 }}>
        <code>{name}</code>
        {label && <span className="muted">{label}</span>}
        {notNeeded && !status?.set ? <span className="muted">not needed</span> : <SecretState s={status} />}
      </div>
      {status?.error && (
        <div className="hint" style={{ marginTop: 2 }}>
          ofrd could not read its secret store: {status.error}
        </div>
      )}
      {status && !status.set && !status.error && !notNeeded && (
        <div className="hint" style={{ marginTop: 2 }}>
          {store ? (
            <>
              Add it in Infisical: project <code>{store.projectId}</code>, environment <code>{store.environment}</code>,
              folder <code>{infisicalFolder(store, factory)}</code>
              {!suggested && example ? ` (the ${example} value)` : ""}. ofrd reads it within 15 seconds, no restart.
              {suggested && (
                <div>
                  Value: <code style={{ overflowWrap: "anywhere" }}>{suggested}</code>
                </div>
              )}
            </>
          ) : (
            <>
              Set it on ofrd's machine{!suggested && example ? ` (paste the ${example} value when asked)` : ""}, then
              restart ofrd:
              <Commands lines={[set, RESTART]} />
            </>
          )}
          {generate && !suggested && (
            <>
              <button type="button" className="link" onClick={() => setSuggested(randomSecret())}>
                suggest a random value
              </button>
            </>
          )}
          {suggested && <div>Use the same value in the sender. This page forgets it when you leave.</div>}
          {!compact && !store && (
            <div>
              <NoService />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
