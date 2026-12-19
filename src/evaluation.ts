// Scorers (§5.7) and benchmarks (§5.8): what a factory defines, read from its
// files, and the numbers the Evaluation screen shows.

import { useQuery } from "@tanstack/react-query";
import { parse } from "yaml";
import { useClient } from "./connection";
import { splitFrontMatter } from "./edit";
import { money } from "./components/bits";
import type { Client } from "./api/client";
import type { ConfigurationSummary, RunView, ScoreView, Target } from "./api/types";

/** A scorer as its `scorer.md` declares it. */
export interface ScorerDef {
  factory: string;
  slug: string;
  name: string;
  workers: string[];
  stages: string[];
  task: boolean;
  samplingRate: number;
  passingScore?: number;
}

/** A benchmark suite as its `suite.yaml` declares it. */
export interface SuiteDef {
  factory: string;
  slug: string;
  name: string;
  target: Target;
  configurations: { name: string; workers: { worker: string; model?: string; harness?: { type?: string; model?: string } }[] }[];
  tasks: string[];
}

function list(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function readScorer(factory: string, slug: string, text: string): ScorerDef {
  const fm = (parse(splitFrontMatter(text).front || "{}") ?? {}) as Record<string, unknown>;
  return {
    factory,
    slug,
    name: typeof fm.name === "string" ? fm.name : slug,
    workers: list(fm.workers),
    stages: list(fm.stages),
    task: fm.scopeMode === "task",
    samplingRate: typeof fm.samplingRate === "number" ? fm.samplingRate : 100,
    passingScore: typeof fm.passingScore === "number" ? fm.passingScore : undefined,
  };
}

export function readSuite(factory: string, slug: string, text: string): SuiteDef {
  const y = (parse(text) ?? {}) as Record<string, unknown>;
  const configurations = Array.isArray(y.configurations)
    ? (y.configurations as Record<string, unknown>[])
        .filter((c) => typeof c?.name === "string")
        .map((c) => ({
          name: c.name as string,
          workers: Array.isArray(c.workers) ? (c.workers as SuiteDef["configurations"][number]["workers"]) : [],
        }))
    : [];
  return {
    factory,
    slug,
    name: typeof y.name === "string" ? y.name : slug,
    target: {
      worker: typeof y.worker === "string" ? y.worker : undefined,
      stage: typeof y.stage === "string" ? y.stage : undefined,
    },
    configurations,
    tasks: list(y.tasks),
  };
}

/** "implement runs", "build visits", "tasks". */
export function scorerTarget(s: ScorerDef): string {
  if (s.task) return "tasks";
  if (s.workers.length) return `${s.workers.join(", ")} runs`;
  if (s.stages.length) return `${s.stages.join(", ")} visits`;
  return "nothing";
}

/** "worker implement", "stage build", "whole tasks". */
export function suiteTarget(t: Target): string {
  if (t.worker) return `worker ${t.worker}`;
  if (t.stage) return `stage ${t.stage}`;
  return "whole tasks";
}

/** What a configuration changes: "implement: claude-opus-4-5". */
export function configurationText(c: SuiteDef["configurations"][number]): string {
  return c.workers
    .map((w) => {
      const model = w.model ?? (w.harness ? [w.harness.type, w.harness.model].filter(Boolean).join(":") : "");
      return model ? `${w.worker}: ${model}` : w.worker;
    })
    .join(", ");
}

async function definitions(client: Client, factory: string): Promise<{ scorers: ScorerDef[]; suites: SuiteDef[] }> {
  const files = await client.factoryFiles(factory);
  const scorerFiles = files.filter((f) => /^scorers\/[^/]+\/scorer\.md$/.test(f.path));
  const suiteFiles = files.filter((f) => /^benchmarks\/[^/]+\/suite\.yaml$/.test(f.path));
  const read = (path: string) => client.factoryFile(factory, path).then((f) => f.content);
  const scorers = await Promise.all(
    scorerFiles.map(async (f) => readScorer(factory, f.path.split("/")[1], await read(f.path))),
  );
  const suites = await Promise.all(suiteFiles.map(async (f) => readSuite(factory, f.path.split("/")[1], await read(f.path))));
  return { scorers, suites };
}

/** Every factory's scorers and suites. A factory that cannot be read is left out. */
export function useDefinitions(factories: string[]) {
  const client = useClient();
  return useQuery({
    queryKey: ["files", "evaluation", ...factories],
    queryFn: async () => {
      const all = await Promise.all(factories.map((f) => definitions(client, f).catch(() => ({ scorers: [], suites: [] }))));
      return { scorers: all.flatMap((a) => a.scorers), suites: all.flatMap((a) => a.suites) };
    },
    enabled: factories.length > 0,
  });
}

export interface ScorerStats {
  done: number;
  passed: number;
  errors: number;
  pending: number;
  cost: number;
}

/** A scorer's verdicts since a time. Errors are not fails, and pending ones are not counted. */
export function stats(scores: ScoreView[], since: number): ScorerStats {
  const out: ScorerStats = { done: 0, passed: 0, errors: 0, pending: 0, cost: 0 };
  for (const s of scores) {
    if (Date.parse(s.createdAt) < since) continue;
    out.cost += s.costUsd ?? 0;
    if (s.status === "pending") out.pending++;
    else if (s.status === "error") out.errors++;
    else {
      out.done++;
      if (s.passed) out.passed++;
    }
  }
  return out;
}

/** Failing verdicts first, then scoring errors, then the rest; newest first within each. */
export function failingFirst(scores: ScoreView[]): ScoreView[] {
  const rank = (s: ScoreView) => (s.status === "done" && s.passed === false ? 0 : s.status === "error" ? 1 : 2);
  return [...scores].sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
}

/** What a score judged, in words: "helper run", "stage build", "whole task". */
export function unitText(s: Pick<ScoreView, "unit">, runs?: RunView[]): string {
  switch (s.unit.kind) {
    case "run": {
      const run = s.unit.run;
      const r = runs?.find((x) => x.id === run);
      return r ? `${r.worker} run` : "run";
    }
    case "stage":
      return `stage ${s.unit.stage}`;
    case "task":
      return "whole task";
  }
}

export function verdict(s: ScoreView): { text: string; cls: string } {
  if (s.status === "pending") return { text: "judging", cls: "state-inprogress" };
  if (s.status === "error") return { text: "error", cls: "" };
  return { text: s.label ?? String(s.score), cls: s.passed ? "state-succeeded" : "state-failed" };
}

export function rate(s: ConfigurationSummary): number {
  return s.judged ? s.correct / s.judged : 0;
}

/** Lowest value as shown, when at least two have one and they do not all tie. */
function best(values: [string, number][], shown: (x: number) => number): [string, number] | undefined {
  if (values.length < 2) return undefined;
  const low = Math.min(...values.map(([, x]) => shown(x)));
  const winners = values.filter(([, x]) => shown(x) === low);
  if (winners.length === values.length) return undefined;
  return [winners.map(([n]) => n).join(" and "), winners[0][1]];
}

/** Best quality, cheapest and fastest, as `ofr benchmark show` names them. */
export function highlights(summary: ConfigurationSummary[]): { label: string; who: string; value: string }[] {
  const out: { label: string; who: string; value: string }[] = [];
  const q = best(
    summary.filter((s) => s.judged > 0).map((s) => [s.configuration, -rate(s)]),
    (x) => Math.round(x * 100),
  );
  if (q) out.push({ label: "Best quality", who: q[0], value: `${Math.round(-q[1] * 100)}% correct` });
  const c = best(
    summary.filter((s) => s.avgCostUsd !== undefined).map((s) => [s.configuration, s.avgCostUsd!]),
    (x) => Math.round(x * 100),
  );
  if (c) out.push({ label: "Cheapest", who: c[0], value: `${money(c[1])} a trial` });
  const t = best(
    summary.filter((s) => s.avgDurationMs !== undefined).map((s) => [s.configuration, s.avgDurationMs!]),
    (x) => Math.floor(x / 1000),
  );
  if (t) out.push({ label: "Fastest", who: t[0], value: `${duration(t[1])} a trial` });
  return out;
}

/** What the comparison lacks, as `ofr benchmark show` warns. */
export function warnings(summary: ConfigurationSummary[], ended: boolean): string[] {
  const out: string[] = [];
  for (const s of summary) {
    const unfinished = s.trials - s.finished;
    if (ended && unfinished > 0)
      out.push(`${s.configuration}: ${unfinished} of ${s.trials} trials did not finish; averages leave them out`);
    const unsuccessful = s.succeeded === undefined ? 0 : s.finished - s.succeeded;
    if (unsuccessful > 0)
      out.push(
        `${s.configuration}: ${unsuccessful} of ${s.trials} trials did not succeed; average cost and time leave them out`,
      );
    const unjudged = Math.max(0, s.finished - s.judged - s.scoringErrors);
    if (ended && unjudged > 0) out.push(`${s.configuration}: ${unjudged} finished trials have no correctness result`);
    if (s.scoringErrors > 0)
      out.push(`${s.configuration}: judging failed for ${s.scoringErrors} trials; they count as neither correct nor incorrect`);
  }
  return out;
}

export function duration(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s >= 3600) return `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
  return `${s}s`;
}
