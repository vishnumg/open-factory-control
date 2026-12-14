// Screens of the final design that need ofrd to report more than it does
// today. Each says what it will show and what ofrd has to add for it.

import type { ReactNode } from "react";
import { Link } from "react-router";

function NotYet({ title, about, shows, needs }: { title: string; about: string; shows: ReactNode; needs: string[] }) {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          <p>{about}</p>
        </div>
      </div>
      <section className="pending">
        <p style={{ marginTop: 0 }}>
          <strong>Not in ofrd yet.</strong> {shows}
        </p>
        <p style={{ marginBottom: 4 }}>This screen needs ofrd to add:</p>
        <ul style={{ margin: 0 }}>
          {needs.map((n) => (
            <li key={n}>
              <code>{n}</code>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Runners() {
  return (
    <NotYet
      title="Sandboxes"
      about="The containers runs work in, on this machine's Docker, and the runners they are made from."
      shows={
        <>
          It will show how many sandboxes are working, kept for a waiting task or left over, each container with its task, runner, CPU and memory (with Logs, Stop and Remove), and every runner with its image, setup commands, network and the workers that use it. Until then, a
          task's own sandbox shows in its side panel, and <code>docker ps --filter name=ofr-</code> lists them.
        </>
      }
      needs={["GET /v1/sandboxes", "DELETE /v1/sandboxes/{id}", "GET /v1/factories/{f}/config (runners)"]}
    />
  );
}

export function Secrets() {
  return (
    <NotYet
      title="Secrets"
      about="Factories declare secret names; ofrd supplies the values from its store. The control centre never shows or sends a value."
      shows={
        <>
          It will show the store (ofrd's environment variables today), and each declared name per factory, who uses it and whether it resolves.
          See <Link to="/integrations">Integrations</Link> for the addresses to paste.
        </>
      }
      needs={["GET /v1/factories/{f}/secrets (names and set/missing only)"]}
    />
  );
}

export function Evaluation() {
  return (
    <NotYet
      title="Evaluation"
      about="Scorers judge finished runs; benchmarks run the same tasks on different settings. Both are runs, so their cost shows like any other. Arrives with phase 5."
      shows={<>It will show each scorer's pass rate over 7 or 30 days, recent scores with their reasons and cost, and benchmarks comparing configurations.</>}
      needs={["Scorer and benchmark runs (phase 5)", "GET /v1/scores", "GET /v1/benchmarks"]}
    />
  );
}
