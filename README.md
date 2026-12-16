# Open Factory Control Centre

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

A browser application for operating
[Open Factory Runtime](https://github.com/vishnumg/open-factory-runtime) (`ofr`).
It shows what is waiting on you, lets you answer gates and questions, follow tasks
live, start and cancel tasks, and create, edit and remove factories, automations
and integrations.

The control centre is a set of static files that talk only to `ofrd`'s `/v1` API
from the browser. It has no server of its own, no accounts and no data store:
`ofrd` holds all state.

## Features

| Screen | Purpose |
| --- | --- |
| Home | What stops a factory from running (no Claude login, missing secrets) and where to fix it; gates, questions and the foreman's "your turn" waiting on you, answered or replied to in place; failed tasks until dismissed; what is running |
| Tasks | Every task, newest first, filtered by state (Active, Blocked, Failed, Complete, All) and factory |
| Task | A conversation with the foreman: the live transcript, its questions, and a box for your next message (queued while the foreman works); state, blueprint stage, cost and runs as a tree; end or cancel |
| New task | A manual trigger, like `ofr run`: factory, target (the foreman, a worker or a stage), prompt and launch repositories |
| Factories | The factories `ofrd` hosts; create one from the starter, or add or reload one from a path on `ofrd`'s machine |
| Factory | Blueprint, workers with their effective settings and where each was set, spend; remove the factory |
| Files | Every file of a factory, editable. `ofrd` validates the changed factory before writing, and refuses a file that changed on disk since you opened it |
| Automations | Every automation with its trigger, next fire and address; add, edit, pause or delete one through a form; fire one by hand; recent deliveries |
| Integrations | Slack, GitHub and custom webhooks per factory: the full address to configure (or what stops senders reaching it), whether `ofrd` has each secret and where to set it, the last delivery; add or edit a webhook |
| Slack setup | Connects Slack to a factory step by step, each step checked with `ofrd`: the integration, a public address, the Slack app (created from a prefilled manifest), its two secrets, events, an automation, and a first mention that starts a task |
| Secrets | Every secret each factory's runs need (declared ones, the Claude login, the clone token), whether `ofrd` has it, and where to set a missing one. ofr only reads secrets, so values never pass through the control centre |

Every edit is sent to `ofrd` as a change set (`POST /v1/factories/{f}/changes`).
The factory's files remain the source of truth, and YAML is edited in a way that
preserves comments and key order.

## Requirements

- A running `ofrd` with its TCP API listener enabled
- Docker, or Node.js 22 or later, to serve the application

## Quick start

1. **Enable `ofrd`'s TCP listener.** In `~/.config/ofr/ofrd.toml`, allow this
   application's origin:

   ```toml
   api_listen = "127.0.0.1:7420"
   api_token_secret = "OFRD_API_TOKEN"
   api_cors_origins = ["http://localhost:8080"]
   ```

   Start `ofrd` with a token in its environment (or, under ofr's
   `scripts/ofrd-service`, `ofrd-service secret set OFRD_API_TOKEN` and
   `ofrd-service restart`; the control centre shows these commands wherever a
   change needs a restart):

   ```sh
   export OFRD_API_TOKEN=$(openssl rand -hex 32)
   ofrd
   ```

2. **Serve the application** with Docker:

   ```sh
   docker build -t ofr-control .
   docker run --rm -p 8080:8080 -e OFRD_ORIGIN=http://127.0.0.1:7420 ofr-control
   ```

   Or with Node.js:

   ```sh
   npm ci && npm run build && npx vite preview --port 8080
   ```

3. **Connect.** Open http://localhost:8080 and enter `ofrd`'s address, the token,
   and your name. Your name is recorded with your answers, as with
   `ofr answer --by`.

The address and token are kept in the browser's local storage until you choose
**Disconnect**.

### Access from another machine

Either keep `api_listen` on loopback and reach both `ofrd` and the application
through Tailscale or an SSH tunnel, or configure `api_tls_cert` and `api_tls_key`
and listen on a reachable address. `ofrd` refuses a non-loopback listener without
TLS. In both cases, add the application's origin, as the browser sees it, to
`api_cors_origins`.

See the `ofrd` [configuration reference](https://github.com/vishnumg/open-factory-runtime/blob/main/docs/ofrd.md#tcp-api-listener)
for every option.

## Development

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run lint     # TypeScript type check
```

The development server proxies `/v1` to `ofrd`'s Unix socket (`$OFR_SOCKET`, else
`$XDG_RUNTIME_DIR/ofr/ofrd.sock`), so no TCP listener is needed: leave the address
empty on the connect page.

### Intent checks

`e2e/` walks what people come here to do, from a fresh `ofrd`, until the real
outcome happens: a first task runs with a Claude login; a Slack mention starts a
task; a GitHub issue event, a custom webhook and a schedule each start one.
Everything is done in the UI except setting secret values, since ofr only reads
secrets: for each one the UI must say it is missing and show the commands to set
it, then the check runs ofr's `scripts/ofrd-service secret set` (so `OFR_SRC` needs
it) and restarts `ofrd` (`e2e/ofrd.sh`). Events
Slack and GitHub would send are signed with those secrets and delivered to `ofrd`'s
ingress.

```sh
OFR_SRC=../open-factory-runtime e2e/start.sh   # fresh ofrd (stub harness) + Vite on :5175
node e2e/intents.cjs                           # or: node e2e/intents.cjs slack
```

It needs Docker and Playwright. A new setup or connect flow is done when it has an
intent here that passes.

The API types in `src/api/types.ts` are maintained by hand to mirror the
`ofr-types` crate in Open Factory Runtime. Keep them in step with it.

## Design

- Lists refresh every few seconds. A task's page follows
  `GET /v1/activity?task=…` live, and resumes after the last item it received when
  the connection drops.
- Activity is read with `fetch` and a stream reader rather than `EventSource`,
  because `EventSource` cannot send an authorization header, and the token is never
  placed in a URL.
- Dismissing a failure on Home is remembered in the current browser only; `ofr`
  has no "resolved" state.

## Security

- Agent output is untrusted. It is rendered only as text, never as HTML.
- The nginx image sends a strict Content-Security-Policy that allows connections
  only to the application itself and `OFRD_ORIGIN`.
- The token grants full control of `ofrd`. Treat it as you would SSH access to
  that machine.

Report vulnerabilities through
[GitHub security advisories](https://github.com/vishnumg/open-factory-control/security/advisories/new).

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
