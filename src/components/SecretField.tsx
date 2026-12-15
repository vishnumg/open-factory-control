// One secret: whether it has a value and where from, and a write-only field
// to set it. Values go to ofrd and are never read back.

import { useState } from "react";
import type { SecretStatus } from "../api/types";
import { ErrorText } from "./bits";
import { randomSecret, useSetSecret } from "../setup";

export function SecretState({ s }: { s?: SecretStatus }) {
  if (!s?.set) return <span className="secret-missing">missing</span>;
  return (
    <span className="secret-set" title={s.source === "environment" ? "Set where ofrd starts; it wins over a stored value." : "Stored in ofrd."}>
      {s.source === "environment" ? "set in ofrd's environment" : "set"}
    </span>
  );
}

export function SecretField({
  factory,
  name,
  status,
  label,
  placeholder,
  generate,
  compact,
}: {
  factory: string;
  name: string;
  status?: SecretStatus;
  /** What the value is, in the user's words, such as "Bot User OAuth Token". */
  label?: string;
  placeholder?: string;
  /** Offer a random value, for senders that take one (webhook signing keys). */
  generate?: boolean;
  compact?: boolean;
}) {
  const set = useSetSecret(factory);
  const [value, setValue] = useState("");
  const [editing, setEditing] = useState(false);
  const [generated, setGenerated] = useState<string | undefined>();
  const open = editing || !status?.set;
  const fromEnv = status?.source === "environment";
  return (
    <div className={compact ? "secret-field compact" : "secret-field"}>
      <div className="row" style={{ gap: 8 }}>
        <code>{name}</code>
        {label && <span className="muted">{label}</span>}
        <SecretState s={status} />
        {status?.set && !editing && !fromEnv && (
          <>
            <button type="button" className="link" onClick={() => setEditing(true)}>
              Replace
            </button>
            <button type="button" className="link" onClick={() => set.mutate({ name })}>
              Remove
            </button>
          </>
        )}
      </div>
      {open && !fromEnv && (
        <form
          className="row"
          style={{ gap: 6, marginTop: 4 }}
          onSubmit={(e) => {
            e.preventDefault();
            const v = value.trim();
            if (!v) return;
            set.mutate(
              { name, value: v },
              {
                onSuccess: () => {
                  setValue("");
                  setEditing(false);
                },
              },
            );
          }}
        >
          <input
            type={generated ? "text" : "password"}
            aria-label={`Value for ${name}`}
            autoComplete="off"
            spellCheck={false}
            placeholder={placeholder ?? "Paste the value"}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setGenerated(undefined);
            }}
            style={{ minWidth: 260, flex: 1 }}
          />
          {generate && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                const g = randomSecret();
                setGenerated(g);
                setValue(g);
              }}
            >
              Generate
            </button>
          )}
          <button type="submit" disabled={!value.trim() || set.isPending}>
            {set.isPending ? "Saving…" : "Save"}
          </button>
          {editing && (
            <button type="button" className="secondary" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </form>
      )}
      {generated && (
        <div className="hint">
          Copy this value into the sender before you save; ofrd never shows it again.{" "}
          <button type="button" className="link" onClick={() => navigator.clipboard?.writeText(generated)}>
            copy
          </button>
        </div>
      )}
      <ErrorText error={set.error} />
    </div>
  );
}
