import { describe, expect, it } from "vitest";
import {
  configurationText,
  duration,
  failingFirst,
  highlights,
  readScorer,
  readSuite,
  scorerTarget,
  stats,
  unitText,
  warnings,
} from "./evaluation";
import { resultText } from "./pages/Evaluation";
import { money } from "./components/bits";
import type { BenchmarkRunView, ConfigurationSummary, ScoreView } from "./api/types";

function score(p: Partial<ScoreView>): ScoreView {
  return {
    task: "t",
    factory: "f",
    scorer: "Quality",
    unit: { kind: "task" },
    status: "done",
    createdAt: "2026-12-16T10:00:00Z",
    ...p,
  };
}

function summary(name: string, correct: number, judged: number, cost: number, ms: number): ConfigurationSummary {
  return {
    configuration: name,
    trials: judged,
    finished: judged,
    correct,
    judged,
    scoringErrors: 0,
    scorers: [],
    avgCostUsd: cost,
    avgDurationMs: ms,
    totalCostUsd: cost * judged,
  };
}

describe("scorer and suite files", () => {
  it("reads what a scorer judges", () => {
    const s = readScorer("f", "q", "---\nname: Quality\nworkers: [helper]\nsamplingRate: 20\n---\nrubric\n");
    expect(s).toMatchObject({ name: "Quality", workers: ["helper"], samplingRate: 20, task: false });
    expect(scorerTarget(s)).toBe("helper runs");
    expect(scorerTarget(readScorer("f", "w", "---\nname: W\nscopeMode: task\n---\n"))).toBe("tasks");
  });

  it("reads a suite's target, configurations and tasks", () => {
    const s = readSuite(
      "f",
      "smoke",
      "name: Smoke\nworker: helper\nconfigurations:\n  - name: fast\n    workers:\n      - worker: helper\n        model: haiku\n  - name: codex\n    workers:\n      - worker: helper\n        harness: {type: codex, model: gpt-5}\ntasks: [a, b]\n",
    );
    expect(s.target).toEqual({ worker: "helper", stage: undefined });
    expect(s.tasks).toEqual(["a", "b"]);
    expect(s.configurations.map(configurationText)).toEqual(["helper: haiku", "helper: codex:gpt-5"]);
  });
});

describe("scores", () => {
  it("counts pass rates over a range, errors apart", () => {
    const since = Date.parse("2026-12-15T00:00:00Z");
    const st = stats(
      [
        score({ passed: true, costUsd: 0.1 }),
        score({ passed: false }),
        score({ status: "error", error: "no label" }),
        score({ status: "pending" }),
        score({ passed: false, createdAt: "2026-12-01T00:00:00Z" }),
      ],
      since,
    );
    expect(st).toEqual({ done: 2, passed: 1, errors: 1, pending: 1, cost: 0.1 });
  });

  it("puts failing verdicts first, then errors", () => {
    const list = failingFirst([
      score({ scorer: "a", passed: true, createdAt: "2026-12-16T12:00:00Z" }),
      score({ scorer: "b", status: "error" }),
      score({ scorer: "c", passed: false }),
    ]);
    expect(list.map((s) => s.scorer)).toEqual(["c", "b", "a"]);
  });

  it("names what was judged", () => {
    const runs = [{ id: "r1", task: "t", worker: "helper", state: "SUCCEEDED" as const, createdAt: "" }];
    expect(unitText({ unit: { kind: "run", run: "r1" } }, runs)).toBe("helper run");
    expect(unitText({ unit: { kind: "stage", stage: "build", run: "r1", finished: 3 } })).toBe("stage build");
    expect(unitText({ unit: { kind: "task" } })).toBe("whole task");
  });
});

describe("benchmark comparison", () => {
  it("names the best, cheapest and fastest, and no one on a tie", () => {
    const s = [summary("opus", 2, 2, 1.5, 90_000), summary("haiku", 1, 2, 0.1, 30_000)];
    expect(highlights(s)).toEqual([
      { label: "Best quality", who: "opus", value: "100% correct" },
      { label: "Cheapest", who: "haiku", value: "$0.10 a trial" },
      { label: "Fastest", who: "haiku", value: "30s a trial" },
    ]);
    expect(highlights([summary("a", 1, 2, 0.1, 30_000), summary("b", 1, 2, 0.1, 30_400)])).toEqual([]);
    expect(highlights(s.slice(0, 1))).toEqual([]);
  });

  it("warns about what is missing once a run ended", () => {
    const s = { ...summary("opus", 1, 1, 1, 1000), trials: 3, finished: 2, scoringErrors: 1 };
    expect(warnings([s], true)).toEqual([
      "opus: 1 of 3 trials did not finish; averages leave them out",
      "opus: judging failed for 1 trials; they count as neither correct nor incorrect",
    ]);
    expect(warnings([s], false)).toHaveLength(1);
  });

  it("sums a run up on one line", () => {
    const run = { summary: [summary("opus", 10, 12, 1.18, 1), summary("codex", 8, 12, 0.82, 1)] } as BenchmarkRunView;
    expect(resultText(run)).toBe("opus 10/12 at $14.16 · codex 8/12 at $9.84");
    expect(duration(190_000)).toBe("3m10s");
  });

  it("shows costs under half a cent, and warns about trials that did not succeed", () => {
    expect(money(0.0025)).toBe("$0.0025");
    expect(money(0)).toBe("$0.00");
    const s = { ...summary("sonnet", 0, 0, 0, 0), trials: 1, finished: 1, succeeded: 0, avgCostUsd: undefined };
    expect(warnings([s], true)[0]).toBe(
      "sonnet: 1 of 1 trials did not succeed; average cost and time leave them out",
    );
  });
});
