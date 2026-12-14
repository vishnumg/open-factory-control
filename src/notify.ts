// Browser notifications for what needs you: a new gate or decision, or a
// task that failed. Only while a control centre tab is open; off unless you
// turn them on in Settings, which also asks the browser for permission.
//
// They come from the same task lists the sidebar already polls, so nothing
// replays activity history: what was already there when the page loaded is
// remembered silently, and only what appears after that is announced.

import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useConnection } from "./connection";
import { openQuestions, title } from "./components/bits";

const KEY = "ofr-control.notify";

export function notifySupported(): boolean {
  return typeof Notification !== "undefined";
}

export function notifyEnabled(): boolean {
  return localStorage.getItem(KEY) === "1" && notifySupported() && Notification.permission === "granted";
}

export async function setNotify(on: boolean): Promise<boolean> {
  if (on && notifySupported() && Notification.permission !== "granted") {
    if ((await Notification.requestPermission()) !== "granted") on = false;
  }
  localStorage.setItem(KEY, on ? "1" : "0");
  return on;
}

function announce(head: string, body: string, task: string) {
  const n = new Notification(head, { body, tag: task });
  n.onclick = () => {
    window.focus();
    window.location.assign(`/tasks/${task}`);
  };
}

export function useNotifications() {
  const { client } = useConnection();
  const blocked = useQuery({
    queryKey: ["tasks", "blocked"],
    queryFn: () => client!.tasks({ states: ["BLOCKED"], limit: 100 }),
    enabled: !!client,
    refetchInterval: 3000,
  });
  const failed = useQuery({
    queryKey: ["tasks", "failed"],
    queryFn: () => client!.tasks({ states: ["FAILED", "ERROR"], limit: 20 }),
    enabled: !!client,
    refetchInterval: 3000,
  });
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!blocked.data || !failed.data) return;
    const items: { key: string; head: string; body: string; task: string }[] = [];
    for (const t of blocked.data)
      for (const q of openQuestions(t))
        items.push({
          key: `q:${q.id}`,
          head: q.gate ? `Gate ${q.gate} · ${t.factory}` : `Decision · ${t.factory}`,
          body: `${title(t, 60)}\n${q.prompt}`,
          task: t.id,
        });
    for (const t of failed.data)
      items.push({ key: `f:${t.id}`, head: `Task ${t.state.toLowerCase()} · ${t.factory}`, body: title(t, 80), task: t.id });
    if (seen.current === null) {
      seen.current = new Set(items.map((i) => i.key));
      return;
    }
    for (const i of items) {
      if (seen.current.has(i.key)) continue;
      seen.current.add(i.key);
      if (notifyEnabled()) announce(i.head, i.body, i.task);
    }
  }, [blocked.data, failed.data]);
}
