// A factory's blueprint (§5.3), drawn from factory.yaml as ofrd parsed it:
// stages in the order the walk reaches them from `start`, each with its
// worker, gates and the edges it can take. Nested scopes draw inside their
// stage.

type Edge = { stage: string; when?: string };

interface StageDef {
  worker?: string;
  to?: string | Edge[] | { stage?: string; when?: string }[];
  gates?: Record<string, { when?: string; prompt?: string }>;
  start?: { to?: string | Edge[] };
  stages?: Record<string, StageDef>;
}

export interface BlueprintDef {
  worker?: string;
  start?: { to?: string | Edge[] };
  stages?: Record<string, StageDef>;
}

export function edgesOf(to: StageDef["to"]): Edge[] {
  if (!to) return [];
  if (typeof to === "string") return [{ stage: to }];
  return to.map((e) => ({ stage: String(e.stage ?? ""), when: e.when }));
}

/**
 * Stage names in the order a walk from `start` reaches them, following each
 * stage's first edge before its others, so the main path reads top to
 * bottom; stages no edge reaches come last.
 */
export function stageOrder(bp: { start?: { to?: StageDef["to"] }; stages?: Record<string, StageDef> }): string[] {
  const stages = bp.stages ?? {};
  const out: string[] = [];
  const visit = (s: string) => {
    if (out.includes(s) || !(s in stages)) return;
    out.push(s);
    for (const e of edgesOf(stages[s].to)) visit(e.stage);
  };
  for (const e of edgesOf(bp.start?.to)) visit(e.stage);
  for (const s of Object.keys(stages)) if (!out.includes(s)) out.push(s);
  return out;
}

function Scope({ def, scopeWorker }: { def: BlueprintDef | StageDef; scopeWorker?: string }) {
  const stages = def.stages ?? {};
  const start = edgesOf(def.start?.to).map((e) => e.stage);
  return (
    <ol className="bp">
      <li className="bp-start">
        Start → {start.join(", ") || "?"}
        {scopeWorker && <span className="muted"> · driven by {scopeWorker}</span>}
      </li>
      {stageOrder(def).map((name) => {
        const s = stages[name];
        const gates = Object.keys(s.gates ?? {});
        return (
          <li key={name} className="bp-stage">
            <div>
              <b>{name}</b> {s.worker && <span className="muted">· {s.worker}</span>}
              {gates.map((g) => (
                <span key={g} className="badge" style={{ marginLeft: 6 }} title={s.gates?.[g]?.prompt}>
                  gate {g}
                </span>
              ))}
            </div>
            {s.stages && (
              <div style={{ marginTop: 6 }}>
                <Scope def={s} scopeWorker={s.worker} />
              </div>
            )}
            <ul className="bp-edges">
              {edgesOf(s.to).map((e, i) => (
                <li key={i}>
                  → {e.stage === "end" ? <i>end</i> : e.stage}
                  {e.when && <span className="muted"> when {e.when}</span>}
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

export function Blueprint({ def }: { def: BlueprintDef }) {
  return <Scope def={def} scopeWorker={def.worker} />;
}
