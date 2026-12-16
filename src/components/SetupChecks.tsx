// What stops a factory from running at all, on Home: no Claude login, or
// declared secrets with no value. Each says where to set it; values never
// pass through the control centre.

import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useClient } from "../connection";
import { SecretField } from "./SecretField";
import { loginOf, missingDeclared } from "../setup";

const q = encodeURIComponent;

export function SetupChecks() {
  const client = useClient();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const names = factories.data?.map((f) => f.name) ?? [];
  const secrets = useQueries({
    queries: names.map((n) => ({ queryKey: ["secrets", n], queryFn: () => client.factorySecrets(n), refetchInterval: 30_000 })),
  });
  const problems = names.flatMap((n, i) => {
    const list = secrets[i]?.data;
    if (!list) return [];
    const login = loginOf(list);
    const missing = missingDeclared(list);
    if ((!login.needed || login.set) && !missing.length) return [];
    return [{ name: n, list, noLogin: login.needed && !login.set, missing }];
  });
  if (!problems.length) return null;
  return (
    <section className="card setup-card" aria-label="Setup needed">
      <h2 style={{ margin: 0, fontSize: 16 }}>Setup needed</h2>
      {problems.map((p) => (
        <div key={p.name} style={{ marginTop: 8 }}>
          <b>
            <Link to={`/factories/${q(p.name)}`}>{p.name}</Link>
          </b>
          {p.noLogin && (
            <>
              <div>
                Runs have no Claude login, so claude reports "Not logged in". Run <code>claude setup-token</code> on any
                machine and give ofrd the token:
              </div>
              <SecretField
                name="CLAUDE_CODE_OAUTH_TOKEN"
                factory={p.name}
                status={p.list.find((s) => s.name === "CLAUDE_CODE_OAUTH_TOKEN")}
                example="sk-ant-oat01-…"
              />
            </>
          )}
          {p.missing.length > 0 && (
            <div>
              Runs that need {p.missing.map((s) => s.name).join(", ")} end in ERROR until{" "}
              {p.missing.length === 1 ? "it has a value" : "they have values"}.{" "}
              <Link to={`/secrets?factory=${q(p.name)}`}>Set {p.missing.length === 1 ? "it" : "them"}</Link>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
