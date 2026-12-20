// Pick a folder on ofrd's machine. A browser's own picker can't give a path
// there (ofrd may run on another machine), so this browses through ofrd's
// GET /v1/folders.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClient } from "../connection";
import type { FolderListing } from "../api/types";
import { ErrorText } from "./bits";

/** The parts of an absolute path, each with the path up to it: "/", "home", "you". */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return [{ name: "/", path: "/" }, ...parts.map((name, i) => ({ name, path: "/" + parts.slice(0, i + 1).join("/") }))];
}

export function FolderPicker({
  start,
  pickLabel,
  canPick = () => true,
  onPick,
  onCancel,
}: {
  /** Where to open; ofrd's home directory when unset. */
  start?: string;
  /** The pick button's words for the folder being shown. */
  pickLabel: (l: FolderListing) => string;
  canPick?: (l: FolderListing) => boolean;
  onPick: (l: FolderListing) => void;
  onCancel: () => void;
}) {
  const client = useClient();
  const [path, setPath] = useState<string | undefined>(start || undefined);
  const [hidden, setHidden] = useState(false);
  const listing = useQuery({
    queryKey: ["folders", path ?? ""],
    queryFn: () => client.folders(path),
    placeholderData: (prev) => prev,
  });
  const l = listing.data;
  const folders = (l?.folders ?? []).filter((f) => hidden || !f.name.startsWith("."));
  return (
    <div className="folder-picker" role="group" aria-label="Pick a folder on ofrd's machine">
      <div className="folder-crumbs">
        {l &&
          crumbs(l.path).map((c, i, all) => (
            <span key={c.path}>
              {i < all.length - 1 ? (
                <button type="button" className="link" onClick={() => setPath(c.path)}>
                  {c.name}
                </button>
              ) : (
                <strong>{c.name}</strong>
              )}
              {i > 0 && i < all.length - 1 && <span className="muted">/</span>}
            </span>
          ))}
        {l?.factory && <span className="badge state-succeeded">factory</span>}
      </div>
      <ErrorText error={listing.error} />
      <ul className="folder-list" aria-busy={listing.isFetching}>
        {l?.parent && (
          <li>
            <button type="button" onClick={() => setPath(l.parent)}>
              ..
            </button>
          </li>
        )}
        {folders.map((f) => (
          <li key={f.path}>
            <button type="button" onClick={() => setPath(f.path)}>
              {f.name}
              {f.factory && <span className="badge state-succeeded">factory</span>}
            </button>
          </li>
        ))}
        {l && folders.length === 0 && <li className="muted">No folders here.</li>}
      </ul>
      <div className="row" style={{ alignItems: "center", justifyContent: "space-between" }}>
        <label className="hint" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          Show hidden folders
        </label>
        <div className="row">
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" disabled={!l || !canPick(l)} onClick={() => l && onPick(l)}>
            {l ? pickLabel(l) : "Use this folder"}
          </button>
        </div>
      </div>
    </div>
  );
}
