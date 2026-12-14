# ofr control centre

A browser app for [ofr](https://github.com/vishnumg/open-factory-runtime), the Open Factory Spec runtime. It shows what is waiting on you, lets you answer gates and decisions, watch tasks live, start and cancel tasks, and create, edit and remove factories, automations and integrations.

It is static files that talk only to ofrd's `/v1` API, from the browser. There is no server of its own, no accounts and no data store: ofrd holds everything.

| Screen | What it is for |
| --- | --- |
| Home | Gates, decisions and the foreman's "your turn" waiting on you, answered or replied to in place; failed tasks until you dismiss them; what is running |
| Tasks | Every task, newest first, by state (Active, Blocked, Failed, Complete, All) and factory |
| Task | A conversation with the foreman: the live transcript, its questions, and a box for your next message (queued while the foreman works); state, blueprint stage, cost and the runs as a tree; end or cancel |
| New task | A manual trigger, like `ofr run`: factory, the foreman or a worker or a stage, prompt, launch repositories |
| Factories | The factories ofrd hosts; create one from the starter, add or reload one from a path on ofrd's machine |
| Factory | Blueprint, workers with their effective settings and where each was set, spend, remove the factory |
| Files | Every file of a factory, editable; ofrd checks the factory as changed before it writes, and refuses a file that changed on disk since you opened it |
| Automations | Every automation with its trigger, next fire and address; add, edit, pause or delete one with a form; fire one by hand; recent deliveries |
| Integrations | Slack, GitHub and custom webhooks per factory: the address to paste, whether ofrd has the secrets, last delivery; connect Slack, add or edit a webhook |
| Secrets | Each factory's declared secrets, set or missing in ofrd, and what uses each (never the values) |

Every edit is a change set sent to ofrd (`POST /v1/factories/{f}/changes`): the factory's files stay the source of truth, and YAML is edited so comments and key order survive.

## Quick start

1. Turn on ofrd's TCP listener in `~/.config/ofr/ofrd.toml`, with this app's origin allowed:

   ```toml
   api_listen = "127.0.0.1:7420"
   api_token_secret = "OFRD_API_TOKEN"
   api_cors_origins = ["http://localhost:8080"]
   ```

   Then start ofrd with a token in its environment: `OFRD_API_TOKEN=$(openssl rand -hex 32) ofrd`.

2. Serve the app, with Docker:

   ```sh
   docker build -t ofr-control .
   docker run --rm -p 8080:8080 -e OFRD_ORIGIN=http://127.0.0.1:7420 ofr-control
   ```

   or with Node: `npm ci && npm run build && npx vite preview --port 8080`.

3. Open http://localhost:8080, enter ofrd's address and token, and your name (it is recorded with your answers, like `ofr answer --by`).

The address and token stay in the browser's local storage until you press Disconnect.

### From a phone or another machine

Keep `api_listen` on loopback and reach both ofrd and the app through Tailscale or an SSH tunnel, or give ofrd `api_tls_cert` and `api_tls_key` and listen on a reachable address. ofrd refuses a non-loopback listener without TLS. Add the app's origin, as the browser sees it, to `api_cors_origins`.

## Development

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run lint     # TypeScript
```

The dev server proxies `/v1` to ofrd's Unix socket (`$OFR_SOCKET`, else `$XDG_RUNTIME_DIR/ofr/ofrd.sock`), so leave the address empty on the connect page and no TCP listener is needed.

The API types in `src/api/types.ts` are written by hand to mirror ofr's `ofr-types` crate. Keep them in step with it.

## How it works

- Lists refresh every few seconds. A task's page follows `GET /v1/activity?task=…` live, and picks up after the last item it saw when the connection drops.
- Activity is read with `fetch` and a stream reader rather than `EventSource`, because `EventSource` cannot send the token header, and the token never goes in a URL.
- Agent text is untrusted. It is rendered only as text, and the nginx image sends a strict Content-Security-Policy.
- Dismissing a failure on Home is remembered in this browser only. ofr has no "resolved" state.

## License

Apache-2.0
