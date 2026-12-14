// Everything ofrd is doing, live, across factories: the same stream as
// `ofr logs -f`, newest last, with a factory filter.

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClient } from "../connection";
import type { Activity } from "../api/types";
import { ActivityItem } from "../components/Transcript";
import { ErrorText, TaskLink } from "../components/bits";

const KEEP = 500;

export function ActivityPage() {
  const client = useClient();
  const factories = useQuery({ queryKey: ["factories"], queryFn: () => client.factories() });
  const [factory, setFactory] = useState("");
  const [items, setItems] = useState<Activity[]>([]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setItems([]);
    const abort = new AbortController();
    let pending: Activity[] = [];
    let timer = 0;
    const flush = () => {
      timer = 0;
      const batch = pending;
      pending = [];
      setItems((prev) => [...prev, ...batch].slice(-KEEP));
    };
    client.followActivity(
      { factory: factory || undefined },
      (a) => {
        setError(null);
        pending.push(a);
        if (!timer) timer = window.setTimeout(flush, 100);
      },
      abort.signal,
      setError,
    );
    return () => {
      abort.abort();
      if (timer) clearTimeout(timer);
    };
  }, [client, factory]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Activity</h1>
          <p>What ofrd is doing, live. The last {KEEP} items.</p>
        </div>
        <select aria-label="Factory" value={factory} onChange={(e) => setFactory(e.target.value)}>
          <option value="">All factories</option>
          {factories.data?.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </div>
      <ErrorText error={error} />
      {items.length === 0 && <p className="empty">Nothing yet.</p>}
      <div className="transcript">
        {items.map((a) => (
          <div key={a.seq} style={{ display: "grid", gridTemplateColumns: "9rem 1fr", gap: 12, alignItems: "start" }}>
            <span className="muted" style={{ fontSize: 12, paddingTop: 6 }}>
              {new Date(a.time).toLocaleTimeString()} · <TaskLink id={a.task} />
            </span>
            <ActivityItem a={a} />
          </div>
        ))}
      </div>
    </div>
  );
}
