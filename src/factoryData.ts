// Reading and changing one factory's files through ofrd. Every change goes
// through `changeFactory`, which checks the factory as changed before it
// writes; afterwards everything read from the factory is fetched again.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAnswerer, useClient } from "./connection";
import type { Client } from "./api/client";
import type { FactoryChanges, FactoryFileContent } from "./api/types";

export function useConfig(name: string, enabled = true) {
  const client = useClient();
  return useQuery({ queryKey: ["config", name], queryFn: () => client.factoryConfig(name), enabled: enabled && !!name });
}

export function useFiles(name: string, enabled = true) {
  const client = useClient();
  return useQuery({ queryKey: ["files", name], queryFn: () => client.factoryFiles(name), enabled: enabled && !!name });
}

export function useSecrets(name: string, enabled = true) {
  const client = useClient();
  return useQuery({
    queryKey: ["secrets", name],
    queryFn: () => client.factorySecrets(name),
    enabled: enabled && !!name,
    refetchInterval: 30_000,
  });
}

/** Everything a change to a factory can make stale. */
export const FACTORY_KEYS = ["factories", "config", "files", "file", "secrets", "automations"];

/**
 * Apply a change set to a factory. `build` reads what it needs (with the
 * client) and returns the change; running it inside the mutation means the
 * files it edits are read just before the change is sent.
 */
export function useChange(factory: string) {
  const client = useClient();
  const by = useAnswerer();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ build }: { build: (c: Client) => Promise<FactoryChanges> | FactoryChanges }) => {
      const changes = await build(client);
      return client.changeFactory(factory, { ...changes, by: by ?? "control centre" });
    },
    onSettled: () => Promise.all(FACTORY_KEYS.map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });
}

/** A file as it is now, or undefined when it does not exist. */
export async function readIfAny(client: Client, factory: string, path: string): Promise<FactoryFileContent | undefined> {
  try {
    return await client.factoryFile(factory, path);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return undefined;
    throw e;
  }
}

/** The ingress base URL, from any trigger that has a full URL. */
export function ingressBase(urls: (string | undefined)[], paths: (string | undefined)[]): string | undefined {
  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    const p = paths[i];
    if (u && p && u.endsWith(p)) return u.slice(0, u.length - p.length);
  }
  return undefined;
}
