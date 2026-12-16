// Secrets: every secret each factory's runs need (declared ones, the Claude
// login, the clone token), whether each has a value and where from, and a
// write-only field to set it. Values go to ofrd and never come back.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { FactoryConfig, SecretRole, SecretStatus } from "../api/types";
import { Empty, ErrorText } from "../components/bits";
import { SecretField } from "../components/SecretField";
import { GITHUB_SECRET, SLACK_SECRETS } from "../edit";
import { useSystem } from "../setup";

const q = encodeURIComponent;

/** What uses a secret: workers whose run spec gets it, and ofr's own uses. */
export function usersOf(name: string, config: FactoryConfig | undefined, role?: SecretRole): string[] {
  const out: string[] = [];
  if (SLACK_SECRETS.includes(name)) out.push("Slack");
  if (role === "harnessLogin") out.push("Claude login (any one is enough)");
  if (role === "cloneToken") out.push("cloning private repositories");
  if (role === "registryCredential") out.push("pulling a runner's private image");
  if (name === GITHUB_SECRET) out.push("GitHub events");
  for (const [w, spec] of Object.entries(config?.resolved.workers ?? {})) if (spec.secrets?.includes(name)) out.push(w);
  return out;
}

export function Secrets() {
  const client = useClient();
  const [params, setParams] = useSearchParams();
  const only = params.get("factory") ?? "";
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const names = (factories.data ?? []).map((f) => f.name).filter((n) => !only || n === only);
  const secrets = useQueries({
    queries: names.map((n) => ({ queryKey: ["secrets", n], queryFn: () => client.factorySecrets(n), refetchInterval: 30_000 })),
  });
  const store = useSystem().data?.secretStore;
  const configs = useQueries({
    queries: names.map((n) => ({ queryKey: ["config", n], queryFn: () => client.factoryConfig(n) })),
  });
  // A login is missing only when no login is set at all.
  const missing = secrets
    .flatMap((s) => {
      const list = s.data ?? [];
      const loginSet = list.some((x) => x.role === "harnessLogin" && x.set);
      return list.filter((x) => !x.set && !(x.role === "harnessLogin" && loginSet) && x.role !== "cloneToken");
    }).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Secrets</h1>
          {store ? (
            <p>
              Every secret each factory's runs read, and whether ofrd has it, from its environment or from Infisical
              (project <code>{store.projectId}</code>, environment <code>{store.environment}</code>, folder{" "}
              <code>{store.path}</code>). ofr only reads secrets: add a missing one in Infisical and ofrd reads it within
              15 seconds. Values never reach this page.
            </p>
          ) : (
            <p>
              Every secret each factory's runs read, and whether ofrd has it in its environment. ofr only reads secrets:
              set a missing one on ofrd's machine with <code>ofrd-service secret set NAME</code>, then run{" "}
              <code>ofrd-service restart</code>. Values never reach this page.
            </p>
          )}
        </div>
        <select aria-label="Factory" value={only} onChange={(e) => setParams(e.target.value ? { factory: e.target.value } : {})}>
          <option value="">All factories</option>
          {factories.data?.map((f) => (
            <option key={f.name}>{f.name}</option>
          ))}
        </select>
      </div>
      <ErrorText error={factories.error ?? secrets.find((s) => s.error)?.error} />
      {missing > 0 && (
        <p className="callout">
          {missing} {missing === 1 ? "secret is" : "secrets are"} missing. A run that needs a missing secret ends in ERROR
          and says which.
        </p>
      )}
      {names.map((n, i) => {
        const list: SecretStatus[] = secrets[i]?.data ?? [];
        return (
          <section key={n} className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: 16 }}>
                <Link to={`/factories/${q(n)}`}>{n}</Link>
              </h2>
              <Link to={`/factories/${q(n)}/files?path=factory.yaml`}>Declare in factory.yaml</Link>
            </div>
            {secrets[i]?.isSuccess && list.length === 0 && <Empty>No secrets declared.</Empty>}
            {list.length > 0 && (
              <div className="table-box" style={{ marginTop: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Secret</th>
                      <th>Used by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => (
                      <tr key={s.name}>
                        <td>
                          <SecretField
                            compact
                            name={s.name}
                            status={s}
                            factory={n}
                            notNeeded={s.role === "harnessLogin" && list.some((x) => x.role === "harnessLogin" && x.set)}
                          />
                        </td>
                        <td>{usersOf(s.name, configs[i]?.data, s.role).join(", ") || <span className="muted">declared only</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
