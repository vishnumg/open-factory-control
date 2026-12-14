// Screens of the final design that need ofrd to report more than it does
// today. Each says what it will show and what ofrd has to add for it.

import type { ReactNode } from "react";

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
