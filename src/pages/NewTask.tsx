// Start a task: a manual trigger with a target and a prompt, like `ofr run`.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import { useClient } from "../connection";
import type { RepoRequest, SubmitTask } from "../api/types";
import { ErrorText } from "../components/bits";

/** `owner/name` or `forge:owner/name`, one per line, as `ofr run --repo` takes them. */
export function parseRepos(text: string): RepoRequest[] | string {
  const repos: RepoRequest[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const [forge, rest] = line.includes(":") ? line.split(/:(.*)/s, 2) : [undefined, line];
    const parts = rest.split("/");
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return `\`${line}\` is not a repository: write owner/name, or forge:owner/name`;
    }
    repos.push({ owner: parts[0], name: parts[1], ...(forge ? { codeForge: forge } : {}) });
  }
  return repos;
}

export function NewTask() {
  const client = useClient();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const [factory, setFactory] = useState(params.get("factory") ?? "");
  const [kind, setKind] = useState<"foreman" | "worker" | "stage">(params.get("worker") ? "worker" : "foreman");
  const [worker, setWorker] = useState(params.get("worker") ?? "");
  const [stage, setStage] = useState("");
  const [prompt, setPrompt] = useState("");
  const [reposText, setReposText] = useState("");
  const [formError, setFormError] = useState("");

  const chosen = factories.data?.find((f) => f.name === (factory || factories.data?.[0]?.name));
  const submit = useMutation({
    mutationFn: (req: SubmitTask) => client.submit(chosen!.name, req),
    onSuccess: (task) => {
      qc.invalidateQueries({ queryKey: ["tasks"] });
      navigate(`/tasks/${task.id}`);
    },
  });

  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h1>New task</h1>
          <p>Start work by hand, like <code>ofr run</code>. The task opens as a conversation.</p>
        </div>
      </div>
      <ErrorText error={factories.error} />
      {factories.isSuccess && factories.data.length === 0 && (
        <p className="empty">Add a factory first, on the Factories page.</p>
      )}
      {chosen && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            const repos = parseRepos(reposText);
            if (typeof repos === "string") return setFormError(repos);
            if (!prompt.trim()) return setFormError("Write what the task should do.");
            setFormError("");
            submit.mutate({
              prompt,
              ...(kind === "worker" ? { worker: worker || chosen.workers[0] } : {}),
              ...(kind === "stage" ? { stage: stage.trim() } : {}),
              ...(repos.length ? { repos } : {}),
            });
          }}
        >
          <label>
            Factory
            <select value={chosen.name} onChange={(e) => setFactory(e.target.value)}>
              {factories.data?.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Target</legend>
            <label className="inline">
              <input type="radio" checked={kind === "foreman"} onChange={() => setKind("foreman")} /> The foreman (
              {chosen.foreman})
            </label>
            <label className="inline">
              <input type="radio" checked={kind === "worker"} onChange={() => setKind("worker")} /> A worker
            </label>
            {kind === "worker" && (
              <select aria-label="Worker" value={worker || chosen.workers[0]} onChange={(e) => setWorker(e.target.value)}>
                {chosen.workers.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            )}
            {chosen.hasBlueprint && (
              <label className="inline">
                <input type="radio" checked={kind === "stage"} onChange={() => setKind("stage")} /> A blueprint stage
              </label>
            )}
            {kind === "stage" && (
              <input aria-label="Stage" placeholder="stage name" value={stage} onChange={(e) => setStage(e.target.value)} />
            )}
          </fieldset>
          <label>
            Prompt
            <textarea rows={8} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          </label>
          <label>
            Extra repositories <span className="muted">(optional, declared in factory.yaml; one owner/name per line)</span>
            <textarea rows={2} value={reposText} onChange={(e) => setReposText(e.target.value)} />
          </label>
          {formError && <div className="error">{formError}</div>}
          <ErrorText error={submit.error} />
          <div>
            <button type="submit" disabled={submit.isPending}>
              Start task
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
