// Where ofrd is and the token for it, kept in this browser's local storage.

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Client, type Connection } from "./api/client";

const KEY = "ofr-control.connection";
const NAME_KEY = "ofr-control.name";

export interface Settings extends Connection {
  /** Recorded with gate answers and fired automations, like `ofr answer --by`. */
  name: string;
}

function load(): Settings | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Connection;
    return { host: c.host ?? "", token: c.token ?? "", name: localStorage.getItem(NAME_KEY) ?? "" };
  } catch {
    return null;
  }
}

interface Ctx {
  settings: Settings | null;
  client: Client | null;
  save(s: Settings): void;
  disconnect(): void;
}

const ConnectionContext = createContext<Ctx | null>(null);

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings | null>(load);
  const value = useMemo<Ctx>(
    () => ({
      settings,
      client: settings ? new Client(settings) : null,
      save(s) {
        localStorage.setItem(KEY, JSON.stringify({ host: s.host, token: s.token }));
        localStorage.setItem(NAME_KEY, s.name);
        setSettings(s);
      },
      disconnect() {
        localStorage.removeItem(KEY);
        setSettings(null);
      },
    }),
    [settings],
  );
  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
}

export function useConnection(): Ctx {
  const c = useContext(ConnectionContext);
  if (!c) throw new Error("useConnection outside ConnectionProvider");
  return c;
}

/** The client; only rendered below the connected part of the app. */
export function useClient(): Client {
  const { client } = useConnection();
  if (!client) throw new Error("not connected");
  return client;
}

/** The name recorded with answers, or undefined to let ofrd leave it out. */
export function useAnswerer(): string | undefined {
  const { settings } = useConnection();
  return settings?.name.trim() || undefined;
}
