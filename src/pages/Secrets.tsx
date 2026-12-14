// Secrets: the names each factory declares, whether ofrd's store has a value
// for each, and what uses it. Values never reach the browser: ofrd reads them
// from its own environment.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { FactoryConfig, SecretStatus } from "../api/types";
import { Empty, ErrorText } from "../components/bits";
import { GITHUB_SECRET, SLACK_SECRETS } from "../edit";

const q = encodeURIComponent;

/** What uses a secret: workers whose run spec gets it, and ofr's own uses. */
export function usersOf(name: string, config: FactoryConfig | undefined): string[] {
  const out: string[] = [];
  if (SLACK_SECRETS.includes(name)) out.push("Slack");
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
  const configs = useQueries({
    queries: names.map((n) => ({ queryKey: ["config", n], queryFn: () => client.factoryConfig(n) })),
  });
  const missing = secrets.flatMap((s) => s.data ?? []).filter((s) => !s.set).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Secrets</h1>
          <p>
            Factories declare secret names in factory.yaml; ofrd supplies each value from its own environment. The control
            centre only sees whether a value is there, never the value.
          </p>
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
          {missing} {missing === 1 ? "secret is" : "secrets are"} missing. Set each as an environment variable where ofrd
          starts (for example in <code>~/.bashrc</code> or its service file), then restart ofrd. A run that needs a missing
          secret ends in ERROR and says which.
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
                      <th>Name</th>
                      <th>In ofrd</th>
                      <th>Used by</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((s) => (
                      <tr key={s.name}>
                        <td>
                          <code>{s.name}</code>
                        </td>
                        <td>{s.set ? <span className="secret-set">Set</span> : <span className="secret-missing">Missing</span>}</td>
                        <td>{usersOf(s.name, configs[i]?.data).join(", ") || <span className="muted">declared only</span>}</td>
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
