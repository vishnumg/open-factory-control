// The /v1 API's JSON, mirrored by hand from ofr's `ofr-types` crate.
// Keep in step with it: field names are camelCase there, except inside
// activity kinds, whose fields keep Rust's snake_case.

export type RunState =
  | "QUEUED"
  | "INPROGRESS"
  | "BLOCKED"
  | "SUCCEEDED"
  | "FAILED"
  | "ERROR"
  | "CANCELLED";

export const UNFINISHED: RunState[] = ["QUEUED", "INPROGRESS", "BLOCKED"];

export function isFinal(s: RunState): boolean {
  return !UNFINISHED.includes(s);
}

export interface Target {
  worker?: string;
  stage?: string;
}

export interface RepoRequest {
  owner: string;
  name: string;
  codeForge?: string;
}

export interface SubmitTask extends Target {
  prompt: string;
  repos?: RepoRequest[];
}

export interface FactoryView {
  name: string;
  path: string;
  description?: string;
  workers: string[];
  foreman: string;
  hasBlueprint: boolean;
  addedAt: string;
}

export interface TriggerView {
  automation: string;
  provider?: string;
  event?: string;
  schedule?: string;
  webhook?: string;
  delivery?: string;
  firedBy?: string;
  /** The chat thread the task started in and talks in, such as a Slack thread. */
  thread?: ThreadRef;
}

export interface ThreadRef {
  integration: string;
  channel: string;
  thread: string;
  message: string;
}

export interface RunView {
  id: string;
  task: string;
  parent?: string;
  worker: string;
  state: RunState;
  reason?: string;
  createdAt: string;
  finishedAt?: string;
  result?: string;
  costUsd?: number;
  stage?: string;
  /** Set on a judge run: the scorer's name. It judges its parent run and never changes the task's state. */
  scorer?: string;
}

/** A blueprint gate, the missing decision when no edge held, or the foreman's "your turn". */
export type QuestionKind = "gate" | "decision" | "reply";

export interface QuestionView {
  id: string;
  task: string;
  run: string;
  /** Absent from ofrd before conversations: then a gate has `gate`, a decision has not. */
  kind?: QuestionKind;
  /** The blueprint stage; empty for a reply. */
  stage: string;
  gate?: string;
  prompt: string;
  outputs?: string;
  note?: string;
  openedAt: string;
  answer?: string;
  answeredBy?: string;
  answeredAt?: string;
}

export interface TaskView {
  id: string;
  factory: string;
  target: Target;
  prompt: string;
  state: RunState;
  createdAt: string;
  finishedAt?: string;
  runs: RunView[];
  stage?: string;
  stageDisplay?: string;
  questions?: QuestionView[];
  trigger?: TriggerView;
  /** Set on a benchmark trial's task. */
  trial?: TrialRef;
}

export interface TriggerSummary {
  provider: string;
  event: string;
  cron?: string;
  schedule?: string;
  nextFire?: string;
  webhook?: string;
  path?: string;
  url?: string;
}

export interface AutomationView {
  name: string;
  displayName?: string;
  enabled: boolean;
  target: Target;
  triggers: TriggerSummary[];
}

export interface FireAutomation {
  payload?: unknown;
  by?: string;
}

export type DeliveryOutcome = "accepted" | "duplicate" | "rejected";

export interface DeliveryView {
  id: string;
  factory: string;
  source: string;
  receivedAt: string;
  key: string;
  outcome: DeliveryOutcome;
  status: number;
  provider?: string;
  event?: string;
  note?: string;
  started?: { automation: string; task: string }[];
}

export interface Answer {
  answer: string;
  by?: string;
}

/** `POST /v1/tasks/{id}/messages`: your next message to the foreman. */
export interface SendMessage {
  text: string;
  by?: string;
}

export interface VersionView {
  version: string;
  api: string;
  specVersion: string;
}

export interface ErrorBody {
  error: string;
  diagnostics?: string[];
}

/** What happened. Kinds this app does not know yet are shown as their name. */
export type ActivityKind =
  | { kind: "task_submitted"; target: Target; prompt: string; trigger?: TriggerView; trial?: TrialRef }
  | { kind: "run_state"; worker: string; state: RunState; parent?: string; reason?: string }
  | { kind: "sandbox_ready"; runner: string; image: string }
  | { kind: "repo_checked_out"; repo: string; path: string; commit: string }
  | { kind: "setup_command"; command: string; exit_code: number; output?: string }
  | { kind: "notice"; message: string }
  | { kind: "egress_blocked"; host: string }
  | { kind: "harness_started"; harness: string; model?: string; session?: string }
  /** `agent`: the subagent that wrote it, when not the run's own agent. */
  | { kind: "message"; text: string; agent?: string }
  | { kind: "tool_call"; id: string; name: string; input: unknown; agent?: string }
  | { kind: "tool_result"; id: string; output: string; is_error?: boolean; agent?: string }
  /** A subagent the run's agent started changed state; it may work on after the agent's turn. */
  | {
      kind: "subagent";
      id: string;
      status: "running" | "completed" | "failed" | "stopped";
      description?: string;
      activity?: string;
      summary?: string;
    }
  | { kind: "stage_started"; stage: string; worker: string; execution: string; inputs?: string }
  | { kind: "stage_finished"; stage: string; to: string; outputs?: string }
  | {
      kind: "gate_opened";
      question: string;
      stage: string;
      gate: string;
      prompt: string;
      outputs: string;
      note?: string;
    }
  | { kind: "decision_asked"; question: string; stage: string; prompt: string }
  | { kind: "answered"; question: string; stage: string; gate?: string; answer: string; by?: string }
  | { kind: "your_turn"; question: string; message: string }
  | { kind: "user_message"; text: string; by?: string; queued?: boolean }
  | { kind: "conversation_ended"; by: string; summary?: string }
  | {
      kind: "result";
      text?: string;
      is_error: boolean;
      cost_usd?: number;
      input_tokens?: number;
      output_tokens?: number;
      turns?: number;
      duration_ms?: number;
      /** The agent took this turn by itself, such as when a background subagent finished. */
      unprompted?: boolean;
    }
  | {
      kind: "score_recorded";
      scorer: string;
      unit: ScoreUnit;
      label: string;
      score: number;
      passed: boolean;
      reasoning?: string;
    }
  | { kind: "scoring_failed"; scorer: string; unit: ScoreUnit; error: string }
  | { kind: "other"; [field: string]: unknown };

export type Activity = {
  schema: number;
  seq: number;
  time: string;
  factory: string;
  task: string;
  run?: string;
} & ActivityKind;

// Changing factories (ofr full control).

export interface FactoryFileView {
  path: string;
  size: number;
  /** Hex SHA-256: the `base` of a later change. */
  sha256: string;
}

export interface FactoryFileContent {
  path: string;
  content: string;
  sha256: string;
}

export interface FileWrite {
  path: string;
  content: string;
  /** The file's sha256 as read; absent for a new file. */
  base?: string;
}

export interface FileDelete {
  path: string;
  base: string;
}

export interface FactoryChanges {
  writes?: FileWrite[];
  deletes?: FileDelete[];
  by?: string;
}

/** Where a value comes from: the store ofrd reads. ofr never stores values. */
export type SecretSource = "environment" | "infisical";
/** Why a factory needs a secret: factory.yaml declares it, a harness logs in with it, or a forge clones with it. */
export type SecretRole = "declared" | "harnessLogin" | "cloneToken" | "registryCredential";

export interface SecretStatus {
  name: string;
  set: boolean;
  /** Where the value comes from; absent when it has none. */
  source?: SecretSource;
  role?: SecretRole;
  /** Why the store could not be read; `set` is then unknown and false. */
  error?: string;
}

/** A secret store ofrd reads after its environment. `path` may hold `{factory}`. */
export interface SecretStoreView {
  type: "infisical";
  url: string;
  projectId: string;
  environment: string;
  path: string;
}

/** `GET /v1/folders`: the folders of one directory on ofrd's machine. */
export interface FolderListing {
  /** Absolute. */
  path: string;
  /** The directory above; none at the root. */
  parent?: string;
  /** Whether a factory.yaml sits in this directory. */
  factory: boolean;
  folders: { name: string; path: string; factory: boolean }[];
}

/** `GET /v1/slack`: the one Slack app every factory on this ofrd shares. */
export interface SlackView {
  /** Where Slack sends events, relative to the ingress URL: `/hooks/slack`. */
  path: string;
  /** The app's signing secret and bot token: ofrd's own secrets. */
  secrets: SecretStatus[];
  /** When ofrd last answered Slack's URL check, since it started. */
  urlCheckedAt?: string;
  /** When ofrd last took a verified event, since it started. */
  lastEventAt?: string;
  /** The last delivery ofrd refused, and why. */
  lastRefusal?: { at: string; status: number; reason: string };
  /** Every enabled Slack trigger, by factory and automation. */
  listeners: SlackListener[];
}

export interface SlackListener {
  factory: string;
  automation: string;
  event: string;
  /** Channels as written; absent when it listens in every channel. */
  channels?: string[];
  except?: string[];
}

/** `GET /v1/system`: how ofrd is reached from outside. */
export interface SystemView {
  ingressListen?: string;
  /** The base URL senders use for webhooks, when the ingress is on. */
  ingressUrl?: string;
  /** The ingress URL names this machine only, so Slack and GitHub cannot reach it. */
  ingressLocalOnly?: boolean;
  /** The secret store ofrd reads after its environment, when one is configured. */
  secretStore?: SecretStoreView;
  /** Where ofrd exports traces (and, for Langfuse, scores), when it does. */
  telemetry?: TelemetryView;
}

export type TelemetryView = { type: "langfuse"; url: string } | { type: "otlp"; endpoint: string };

/** One run spec as `ofr config` resolves it. */
export interface RunSpecView {
  worker: string;
  workerRole?: string;
  harness?: { type?: string; model?: string; reasoningLevel?: string };
  runner?: { name?: string; description?: string; platform?: { linux?: { dockerImage?: string } } } | null;
  secrets?: string[];
  mcpServers?: Record<string, unknown>;
  repositories?: { owner: string; name: string; codeForge?: string }[];
  networkPolicy?: { allowedHosts?: string[]; deniedHosts?: string[] } | null;
  skills?: string[];
  prompt?: string;
  origins?: Record<string, string>;
}

export interface FactoryConfig {
  /** factory.yaml as parsed. */
  manifest: Record<string, unknown>;
  resolved: {
    name: string;
    workers: Record<string, RunSpecView>;
    stages: Record<string, RunSpecView>;
    automations?: Record<string, RunSpecView>;
    /** Scorers by name: their judges' settings. */
    scorers?: Record<string, RunSpecView>;
    /** `SUITE/correctness` and `SUITE/CONFIGURATION/WORKER`. */
    benchmarks?: Record<string, RunSpecView>;
  };
}

// Evaluation (§5.7 scorers, §5.8 benchmarks).

/** What one score judged: a worker's run, one visit to a stage, or the whole task. */
export type ScoreUnit =
  | { kind: "run"; run: string }
  | { kind: "stage"; stage: string; run: string; finished: number }
  | { kind: "task" };

/** `pending` while the judge works; `error` means no verdict, never a fail. */
export type ScoreStatus = "pending" | "done" | "error";

export interface ScoreView {
  task: string;
  factory: string;
  scorer: string;
  unit: ScoreUnit;
  status: ScoreStatus;
  label?: string;
  score?: number;
  /** score >= the scorer's passingScore. */
  passed?: boolean;
  reasoning?: string;
  error?: string;
  scorerRun?: string;
  costUsd?: number;
  createdAt: string;
  finishedAt?: string;
}

export interface ScoreRequest {
  run?: string;
  scorer?: string;
}

export interface TrialRef {
  benchmarkRun: string;
  suite: string;
  configuration: string;
  task: string;
}

export interface StartBenchmark {
  configurations?: string[];
  tasks?: string[];
  parallel?: number;
}

export interface TrialView {
  configuration: string;
  taskSlug: string;
  title: string;
  task?: string;
  state: RunState;
  correct?: boolean;
  scores?: ScoreView[];
  costUsd?: number;
  judgeCostUsd?: number;
  durationMs?: number;
}

export interface ScorerAverage {
  scorer: string;
  average: number;
  count: number;
}

export interface ConfigurationSummary {
  configuration: string;
  trials: number;
  finished: number;
  /** Trials that succeeded: the only ones average cost and time are taken over. */
  succeeded?: number;
  correct: number;
  judged: number;
  scoringErrors: number;
  scorers: ScorerAverage[];
  avgCostUsd?: number;
  avgDurationMs?: number;
  totalCostUsd: number;
}

export interface BenchmarkRunView {
  id: string;
  factory: string;
  suite: string;
  suiteSlug: string;
  target: Target;
  parallel: number;
  state: RunState;
  createdAt: string;
  finishedAt?: string;
  trials: TrialView[];
  summary: ConfigurationSummary[];
}
