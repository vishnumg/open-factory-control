// A small client for ofrd's /v1 API, from the browser.
//
// `host` is ofrd's TCP listener, such as `http://127.0.0.1:7420`, or empty
// for this page's own origin (the dev server's proxy to the Unix socket).
// Every request carries the token as a bearer token. Activity is read with
// fetch and a stream reader, not EventSource, because EventSource cannot send
// an Authorization header and the token must never go in a URL.

import type {
  Activity,
  Answer,
  AutomationView,
  BenchmarkRunView,
  DeliveryView,
  ErrorBody,
  FactoryChanges,
  FactoryConfig,
  FactoryFileContent,
  FactoryFileView,
  FactoryView,
  FireAutomation,
  QuestionView,
  ScoreRequest,
  ScoreView,
  StartBenchmark,
  RunState,
  SecretStatus,
  SendMessage,
  SubmitTask,
  TaskView,
  VersionView,
  FolderListing,
  SlackView,
  SystemView,
} from "./types";

export interface Connection {
  host: string;
  token: string;
}

/**
 * The words for an answer that is not ofrd's JSON error. ofrd answers every
 * route it has with JSON, so a bare 404 means it has no such route: it is
 * older than this control centre.
 */
export function unexpectedAnswer(method: string, path: string, status: number, text: string): string {
  if (status === 404 && !text.trim()) {
    const route = path.split("?")[0];
    return `This ofrd is older than the control centre: it has no ${method} ${route}. Update ofrd (pull open-factory-runtime, cargo build --release) and run ofrd-service restart.`;
  }
  return `ofrd answered ${status}: ${text}`;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: ErrorBody;
  constructor(status: number, body: ErrorBody) {
    super(body.error);
    this.status = status;
    this.body = body;
  }
}

export interface TaskQuery {
  factory?: string;
  states?: RunState[];
  before?: string;
  limit?: number;
}

const seg = encodeURIComponent;

export class Client {
  readonly conn: Connection;

  constructor(conn: Connection) {
    this.conn = conn;
  }

  private url(path: string): string {
    return this.conn.host.replace(/\/+$/, "") + path;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const h: Record<string, string> = { ...extra };
    if (this.conn.token) h.Authorization = `Bearer ${this.conn.token}`;
    return h;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let resp: Response;
    try {
      resp = await fetch(this.url(path), {
        method,
        headers: this.headers(body === undefined ? {} : { "Content-Type": "application/json" }),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new ApiError(0, { error: `could not reach ofrd at ${this.conn.host || "this origin"}: ${String(e)}` });
    }
    const text = await resp.text();
    if (!resp.ok) {
      let err: ErrorBody;
      try {
        err = JSON.parse(text) as ErrorBody;
      } catch {
        err = { error: unexpectedAnswer(method, path, resp.status, text) };
      }
      throw new ApiError(resp.status, err);
    }
    return JSON.parse(text) as T;
  }

  version(): Promise<VersionView> {
    return this.call("GET", "/v1/version");
  }

  factories(): Promise<FactoryView[]> {
    return this.call("GET", "/v1/factories");
  }

  addFactory(path: string): Promise<FactoryView> {
    return this.call("POST", "/v1/factories", { path });
  }

  factory(name: string): Promise<FactoryView> {
    return this.call("GET", `/v1/factories/${seg(name)}`);
  }

  /** The folders of one directory on ofrd's machine; ofrd's home directory without a path. */
  folders(path?: string): Promise<FolderListing> {
    return this.call("GET", `/v1/folders${path ? `?path=${encodeURIComponent(path)}` : ""}`);
  }

  /** Write the starter factory into an empty or missing directory, and add it. */
  newFactory(path: string, name: string): Promise<FactoryView> {
    return this.call("POST", "/v1/factories", { path, init: { name } });
  }

  /** Stop hosting a factory; its files stay. */
  removeFactory(name: string): Promise<FactoryView> {
    return this.call("DELETE", `/v1/factories/${seg(name)}`);
  }

  factoryFiles(name: string): Promise<FactoryFileView[]> {
    return this.call("GET", `/v1/factories/${seg(name)}/files`);
  }

  factoryFile(name: string, path: string): Promise<FactoryFileContent> {
    return this.call("GET", `/v1/factories/${seg(name)}/files/${path.split("/").map(seg).join("/")}`);
  }

  /** Write and delete files together, only if the factory as changed is valid. */
  changeFactory(name: string, changes: FactoryChanges): Promise<FactoryView> {
    return this.call("POST", `/v1/factories/${seg(name)}/changes`, changes);
  }

  factorySecrets(name: string): Promise<SecretStatus[]> {
    return this.call("GET", `/v1/factories/${seg(name)}/secrets`);
  }

  system(): Promise<SystemView> {
    return this.call("GET", "/v1/system");
  }

  /** The Slack app every factory shares. */
  slack(): Promise<SlackView> {
    return this.call("GET", "/v1/slack");
  }

  factoryConfig(name: string): Promise<FactoryConfig> {
    return this.call("GET", `/v1/factories/${seg(name)}/config`);
  }

  submit(factory: string, req: SubmitTask): Promise<TaskView> {
    return this.call("POST", `/v1/factories/${seg(factory)}/tasks`, req);
  }

  automations(factory: string): Promise<AutomationView[]> {
    return this.call("GET", `/v1/factories/${seg(factory)}/automations`);
  }

  fire(factory: string, automation: string, req: FireAutomation): Promise<TaskView> {
    return this.call("POST", `/v1/factories/${seg(factory)}/automations/${seg(automation)}/fire`, req);
  }

  deliveries(factory: string, limit = 50): Promise<DeliveryView[]> {
    return this.call("GET", `/v1/factories/${seg(factory)}/deliveries?limit=${limit}`);
  }

  tasks(q: TaskQuery = {}): Promise<TaskView[]> {
    const p = new URLSearchParams();
    if (q.factory) p.set("factory", q.factory);
    if (q.states?.length) p.set("state", q.states.join(","));
    if (q.before) p.set("before", q.before);
    if (q.limit) p.set("limit", String(q.limit));
    const qs = p.toString();
    return this.call("GET", `/v1/tasks${qs ? `?${qs}` : ""}`);
  }

  task(id: string): Promise<TaskView> {
    return this.call("GET", `/v1/tasks/${seg(id)}`);
  }

  cancel(id: string): Promise<TaskView> {
    return this.call("DELETE", `/v1/tasks/${seg(id)}`);
  }

  /** Your next message to the foreman of a conversation; waits for its turn if it is working. */
  sendMessage(task: string, message: SendMessage): Promise<TaskView> {
    return this.call("POST", `/v1/tasks/${seg(task)}/messages`, message);
  }

  /** End a conversation: now, or when the foreman's turn ends. The task ends SUCCEEDED. */
  endTask(task: string, by?: string): Promise<TaskView> {
    return this.call("POST", `/v1/tasks/${seg(task)}/end`, by ? { by } : {});
  }

  answer(task: string, q: Pick<QuestionView, "stage" | "gate">, answer: Answer): Promise<QuestionView> {
    const path = q.gate
      ? `/v1/tasks/${seg(task)}/gates/${seg(q.stage)}/${seg(q.gate)}`
      : `/v1/tasks/${seg(task)}/stages/${seg(q.stage)}/decision`;
    return this.call("POST", path, answer);
  }

  /** A task's scores, newest first. */
  taskScores(task: string): Promise<ScoreView[]> {
    return this.call("GET", `/v1/tasks/${seg(task)}/scores`);
  }

  /** Judge a task now with its factory's scorers, whatever their sampling rates. */
  score(task: string, req: ScoreRequest = {}): Promise<ScoreView[]> {
    return this.call("POST", `/v1/tasks/${seg(task)}/scores`, req);
  }

  /** A factory's latest scores, newest first. */
  factoryScores(factory: string, q: { scorer?: string; failing?: boolean; limit?: number } = {}): Promise<ScoreView[]> {
    const p = new URLSearchParams();
    if (q.scorer) p.set("scorer", q.scorer);
    if (q.failing) p.set("failing", "true");
    p.set("limit", String(q.limit ?? 50));
    return this.call("GET", `/v1/factories/${seg(factory)}/scores?${p}`);
  }

  startBenchmark(factory: string, suite: string, req: StartBenchmark = {}): Promise<BenchmarkRunView> {
    return this.call("POST", `/v1/factories/${seg(factory)}/benchmarks/${seg(suite)}/runs`, req);
  }

  benchmarkRuns(factory?: string, limit = 50): Promise<BenchmarkRunView[]> {
    const p = new URLSearchParams({ limit: String(limit) });
    if (factory) p.set("factory", factory);
    return this.call("GET", `/v1/benchmark-runs?${p}`);
  }

  benchmarkRun(id: string): Promise<BenchmarkRunView> {
    return this.call("GET", `/v1/benchmark-runs/${seg(id)}`);
  }

  /** No more trials start; running ones are cancelled. */
  cancelBenchmark(id: string): Promise<BenchmarkRunView> {
    return this.call("POST", `/v1/benchmark-runs/${seg(id)}/cancel`);
  }

  /**
   * Follow a task's activity: recorded items first, then live ones. Calls
   * `onItem` for each, and reconnects from the last item seen when the
   * connection drops, until `signal` aborts.
   */
  async followActivity(
    filter: { task?: string; factory?: string },
    onItem: (a: Activity) => void,
    signal: AbortSignal,
    onError?: (e: unknown) => void,
  ): Promise<void> {
    let after = 0;
    let delay = 500;
    while (!signal.aborted) {
      const p = new URLSearchParams();
      if (filter.task) p.set("task", filter.task);
      if (filter.factory) p.set("factory", filter.factory);
      if (after) p.set("after", String(after));
      try {
        const resp = await fetch(this.url(`/v1/activity?${p}`), {
          headers: this.headers({ Accept: "text/event-stream" }),
          signal,
        });
        if (!resp.ok || !resp.body) {
          const text = await resp.text();
          let err: ErrorBody;
          try {
            err = JSON.parse(text) as ErrorBody;
          } catch {
            err = { error: `ofrd answered ${resp.status}` };
          }
          throw new ApiError(resp.status, err);
        }
        delay = 500;
        for await (const data of sseData(resp.body)) {
          const a = JSON.parse(data) as Activity;
          after = Math.max(after, a.seq);
          onItem(a);
        }
      } catch (e) {
        if (signal.aborted) return;
        onError?.(e);
        // Credentials and missing tasks do not fix themselves.
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) return;
      }
      await sleep(delay, signal);
      delay = Math.min(delay * 2, 10_000);
    }
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });
}

/** The `data` of each server-sent event in a byte stream. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let end: number;
      while ((end = buf.indexOf("\n\n")) >= 0) {
        const event = buf.slice(0, end);
        buf = buf.slice(end + 2);
        const data = event
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).replace(/^ /, ""));
        if (data.length) yield data.join("\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
