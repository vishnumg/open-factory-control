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

/** "foreman", "worker:<name>" or "stage", the choices of "Talk to". */
type TalkTo = string;

export function NewTask() {
  const client = useClient();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const [factory, setFactory] = useState(params.get("factory") ?? "");
  const [talkTo, setTalkTo] = useState<TalkTo>(params.get("worker") ? `worker:${params.get("worker")}` : "foreman");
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
  const start = () => {
    if (!chosen) return;
    const repos = parseRepos(reposText);
    if (typeof repos === "string") return setFormError(repos);
    if (!prompt.trim()) return setFormError("Write what the task should do.");
    if (talkTo === "stage" && !stage.trim()) return setFormError("Name the stage to start at.");
    setFormError("");
    submit.mutate({
      prompt,
      ...(talkTo.startsWith("worker:") ? { worker: talkTo.slice("worker:".length) } : {}),
      ...(talkTo === "stage" ? { stage: stage.trim() } : {}),
      ...(repos.length ? { repos } : {}),
    });
  };

  return (
    <div className="page narrow">
      <div className="page-head">
        <div>
          <h1>New task</h1>
          <p>Start work by hand, like <code>ofr run</code>. Ctrl + Enter starts it.</p>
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
            start();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              start();
            }
          }}
        >
          <label>
            Factory
            <select
              value={chosen.name}
              onChange={(e) => {
                setFactory(e.target.value);
                setTalkTo("foreman");
              }}
            >
              {factories.data?.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </select>
          </label>
          <label>
            Talk to
            <select value={talkTo} onChange={(e) => setTalkTo(e.target.value)}>
              <option value="foreman">Foreman ({chosen.foreman}), as a conversation</option>
              {chosen.hasBlueprint && <option value="stage">A blueprint stage…</option>}
              {chosen.workers
                .filter((w) => w !== chosen.foreman)
                .map((w) => (
                  <option key={w} value={`worker:${w}`}>
                    Worker: {w}
                  </option>
                ))}
            </select>
          </label>
          {talkTo === "stage" && (
            <label>
              Stage
              <input placeholder="stage name, such as triage" value={stage} onChange={(e) => setStage(e.target.value)} />
            </label>
          )}
          <label>
            Message
            <textarea rows={8} value={prompt} onChange={(e) => setPrompt(e.target.value)} autoFocus />
          </label>
          <span className="hint">
            {talkTo === "foreman"
              ? "The foreman replies on the task's page and keeps working until the task ends."
              : "The task opens on its own page, where you follow it and answer its gates."}
          </span>
          <label>
            Extra repositories <span className="muted">(optional: deferred ones declared in factory.yaml, one owner/name per line)</span>
            <textarea rows={2} value={reposText} onChange={(e) => setReposText(e.target.value)} />
          </label>
          {formError && <div className="error">{formError}</div>}
          <ErrorText error={submit.error} />
          <div className="row">
            <button type="button" className="secondary" onClick={() => navigate(-1)}>
              Cancel
            </button>
            <button type="submit" disabled={submit.isPending}>
              Start
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
