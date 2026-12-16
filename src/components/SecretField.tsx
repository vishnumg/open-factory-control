// One secret: whether ofrd's secret store has a value, and when it has none,
// where to set it. ofr only reads secrets, so the control centre never sends
// or holds a value: values are set in the store ofrd reads (its environment
// today), then ofrd is restarted.

import { useState } from "react";
import type { SecretStatus } from "../api/types";
import { randomSecret } from "../setup";

export function SecretState({ s }: { s?: SecretStatus }) {
  if (!s?.set) return <span className="secret-missing">missing</span>;
  return <span className="secret-set" title="ofrd reads it from its environment.">set</span>;
}

function Copy({ text }: { text: string }) {
  return (
    <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(text)}>
      copy
    </button>
  );
}

export function SecretField({
  name,
  status,
  label,
  example,
  generate,
  compact,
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
}) {
  const [suggested, setSuggested] = useState<string | undefined>();
  const line = `export ${name}=${suggested ?? (example ? `'${example}'` : "'…'")}`;
  return (
    <div className={compact ? "secret-field compact" : "secret-field"}>
      <div className="row" style={{ gap: 8 }}>
        <code>{name}</code>
        {label && <span className="muted">{label}</span>}
        <SecretState s={status} />
      </div>
      {status && !status.set && (
        <div className="hint" style={{ marginTop: 2 }}>
          Set it where ofrd reads secrets (its environment), then restart ofrd:{" "}
          <code style={{ overflowWrap: "anywhere" }}>{line}</code> <Copy text={line} />
          {generate && !suggested && (
            <>
              {" · "}
              <button type="button" className="link" onClick={() => setSuggested(randomSecret())}>
                suggest a random value
              </button>
            </>
          )}
          {suggested && <div>Use the same value in the sender. This page forgets it when you leave.</div>}
        </div>
      )}
    </div>
  );
}
