// Factory > Files: every file of the factory's tree, editable. Saving sends
// the file with the hash it was read at; ofrd checks the factory as changed
// and writes only if it is valid, so problems show here with file and line.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { useClient } from "../connection";
import { ApiError } from "../api/client";
import { Empty, ErrorText } from "../components/bits";
import { useChange, useFiles } from "../factoryData";

const q = encodeURIComponent;

/** Where a new file goes, by what it is. */
const NEW_FILE_HINTS = [
  "workers/<name>/worker.md",
  "stages/<name>.md",
  "skills/<name>/SKILL.md",
  "runners/<name>.yaml",
  "automations/<name>/automation.md",
  "webhooks/<name>.yaml",
];

function Editor({ factory, path, isNew, onDone }: { factory: string; path: string; isNew: boolean; onDone: (p?: string) => void }) {
  const client = useClient();
  const file = useQuery({
    queryKey: ["file", factory, path],
    queryFn: () => client.factoryFile(factory, path),
    enabled: !isNew,
  });
  const [text, setText] = useState<string | undefined>(isNew ? "" : undefined);
  const [base, setBase] = useState<string | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (file.data && text === undefined) {
      setText(file.data.content);
      setBase(file.data.sha256);
    }
  }, [file.data, text]);
  const change = useChange(factory);
  const conflict = change.error instanceof ApiError && change.error.status === 409;
  const dirty = isNew ? (text ?? "") !== "" : file.data !== undefined && text !== file.data.content;

  const reloadFromDisk = async () => {
    const fresh = await file.refetch();
    if (fresh.data) {
      setText(fresh.data.content);
      setBase(fresh.data.sha256);
    }
    change.reset();
  };

  return (
    <section className="card" style={{ flex: 1, minWidth: 0 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
        <code style={{ fontWeight: 600 }}>{path}</code>
        <span className="muted" style={{ fontSize: 12 }}>
          {isNew ? "new file" : dirty ? "unsaved changes" : "saved"}
        </span>
      </div>
      <ErrorText error={file.error} />
      {text !== undefined && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            change.mutate(
              { build: () => ({ writes: [{ path, content: text, base: isNew ? undefined : base }] }) },
              {
                onSuccess: async () => {
                  const fresh = await client.factoryFile(factory, path);
                  setText(fresh.content);
                  setBase(fresh.sha256);
                  if (isNew) onDone(path);
                },
              },
            );
          }}
        >
          <textarea
            aria-label={`Contents of ${path}`}
            className="code"
            rows={24}
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {conflict ? (
            <div className="error" role="alert">
              This file changed on disk since you opened it, so nothing was saved.{" "}
              <button type="button" className="link" onClick={reloadFromDisk}>
                Load it as it is now
              </button>{" "}
              (your edits here are replaced).
            </div>
          ) : (
            <ErrorText error={change.error} />
          )}
          {change.isSuccess && !dirty && <div className="muted">Saved. ofrd checked the factory and reloaded it.</div>}
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="row">
              <button type="submit" disabled={change.isPending || !dirty}>
                {change.isPending ? "Checking…" : "Save"}
              </button>
              {!isNew && dirty && (
                <button type="button" className="secondary" onClick={() => setText(file.data?.content)}>
                  Discard changes
                </button>
              )}
            </div>
            {!isNew &&
              (confirmDelete ? (
                <span className="row">
                  <span className="muted">Delete {path}?</span>
                  <button
                    type="button"
                    className="danger"
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({ build: () => ({ deletes: [{ path, base: base ?? "" }] }) }, { onSuccess: () => onDone() })
                    }
                  >
                    Delete
                  </button>
                  <button type="button" className="secondary" onClick={() => setConfirmDelete(false)}>
                    Keep
                  </button>
                </span>
              ) : (
                <button type="button" className="secondary" onClick={() => setConfirmDelete(true)}>
                  Delete file
                </button>
              ))}
          </div>
        </form>
      )}
    </section>
  );
}

export function FactoryFiles() {
  const { name = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const files = useFiles(name);
  const open = params.get("path") ?? "";
  const isNew = params.get("new") === "1";
  const [newPath, setNewPath] = useState("");
  const select = (p?: string, fresh = false) => setParams(p ? { path: p, ...(fresh ? { new: "1" } : {}) } : {});
  const groups = new Map<string, string[]>();
  for (const f of files.data ?? []) {
    const top = f.path.includes("/") ? f.path.split("/")[0] : "";
    groups.set(top, [...(groups.get(top) ?? []), f.path]);
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="hint">
            <Link to="/factories">Factories</Link> / <Link to={`/factories/${q(name)}`}>{name}</Link> /
          </div>
          <h1>Files</h1>
          <p>
            The factory's own files. Saving checks the whole factory first; if it would be invalid, nothing is written
            and the problems show with file and line. New tasks use the saved files; running tasks keep theirs.
          </p>
        </div>
      </div>
      <ErrorText error={files.error} />
      <div className="row" style={{ alignItems: "flex-start", gap: 16 }}>
        <nav aria-label="Files" className="card" style={{ width: 280, flexShrink: 0 }}>
          {files.isSuccess && files.data.length === 0 && <Empty>No files.</Empty>}
          {[...groups.entries()].map(([dir, paths]) => (
            <div key={dir} style={{ marginBottom: 8 }}>
              {dir && <div className="label">{dir}/</div>}
              {paths.map((p) => (
                <div key={p}>
                  <button
                    type="button"
                    className="link"
                    aria-current={p === open ? "true" : undefined}
                    style={{ fontWeight: p === open ? 700 : 400, textAlign: "left" }}
                    onClick={() => select(p)}
                  >
                    {dir ? p.slice(dir.length + 1) : p}
                  </button>
                </div>
              ))}
            </div>
          ))}
          <form
            className="stack"
            style={{ marginTop: 12 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (newPath.trim()) select(newPath.trim(), true);
              setNewPath("");
            }}
          >
            <label>
              New file
              <input
                placeholder="workers/reviewer/worker.md"
                value={newPath}
                onChange={(e) => setNewPath(e.target.value)}
                list="new-file-hints"
              />
            </label>
            <datalist id="new-file-hints">
              {NEW_FILE_HINTS.map((h) => (
                <option key={h} value={h} />
              ))}
            </datalist>
            <button type="submit" className="secondary" disabled={!newPath.trim()}>
              Create
            </button>
          </form>
        </nav>
        {open ? (
          <Editor key={`${open}:${isNew}`} factory={name} path={open} isNew={isNew} onDone={(p) => select(p)} />
        ) : (
          <section className="card" style={{ flex: 1 }}>
            <p className="muted" style={{ margin: 0 }}>
              Pick a file to edit. Automations and integrations also have forms, on{" "}
              <Link to={`/automations?factory=${q(name)}`}>Automations</Link> and <Link to="/integrations">Integrations</Link>.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
