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
      title="Runners"
      about="Where runs execute, and the sandboxes they run in."
      shows={
        <>
          It will list each runner, the live sandboxes with their task, and left-over sandboxes to remove. Until then, a
          task's own sandbox shows in its side panel, and <code>docker ps --filter name=ofr-</code> lists them.
        </>
      }
      needs={["GET /v1/runners", "GET /v1/sandboxes", "DELETE /v1/sandboxes/{id}"]}
    />
  );
}

export function Secrets() {
  return (
    <NotYet
      title="Secrets"
      about="Whether each secret a factory names has a value in ofrd's environment. Values never leave ofrd."
      shows={
        <>
          It will show each declared secret as set or missing, per factory, and which integration or worker needs it.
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
      about="How well each factory's workers do over time: success rate, cost and turns per task."
      shows={<>It will chart finished tasks by worker and stage, and compare runs of the same automation.</>}
      needs={["GET /v1/factories/{f}/stats"]}
    />
  );
}
