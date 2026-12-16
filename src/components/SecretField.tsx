// One secret: whether ofrd can read it, and when it can't, the commands that
// set it. ofr only reads secrets, so the control centre never sends or holds a
// value: values go in ofrd's environment (ofrd-service's secrets file), then
// ofrd restarts.

import { useState } from "react";
import type { SecretStatus } from "../api/types";
import { randomSecret } from "../setup";
import { Commands, NoService, RESTART } from "./Commands";

export function SecretState({ s }: { s?: SecretStatus }) {
  if (!s?.set) return <span className="secret-missing">missing</span>;
  return <span className="secret-set" title="ofrd reads it from its environment.">set</span>;
}

export function SecretField({
  name,
  status,
  label,
  example,
  generate,
  compact,
  notNeeded,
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
}) {
  const [suggested, setSuggested] = useState<string | undefined>();
  const set = suggested ? `ofrd-service secret set ${name} '${suggested}'` : `ofrd-service secret set ${name}`;
  return (
    <div className={compact ? "secret-field compact" : "secret-field"}>
      <div className="row" style={{ gap: 8 }}>
        <code>{name}</code>
        {label && <span className="muted">{label}</span>}
        {notNeeded && !status?.set ? <span className="muted">not needed</span> : <SecretState s={status} />}
      </div>
      {status && !status.set && !notNeeded && (
        <div className="hint" style={{ marginTop: 2 }}>
          Set it on ofrd's machine{!suggested && example ? ` (paste the ${example} value when asked)` : ""}, then restart
          ofrd:
          <Commands lines={[set, RESTART]} />
          {generate && !suggested && (
            <>
              <button type="button" className="link" onClick={() => setSuggested(randomSecret())}>
                suggest a random value
              </button>
            </>
          )}
          {suggested && <div>Use the same value in the sender. This page forgets it when you leave.</div>}
          {!compact && (
            <div>
              <NoService />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
