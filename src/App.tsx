import { useQuery } from "@tanstack/react-query";
import { NavLink, Link, Navigate, Route, Routes } from "react-router";
import type { ReactNode } from "react";
import { useConnection } from "./connection";
import { Connect } from "./pages/Connect";
import { Factories, Factory } from "./pages/Factories";
import { Home, waitingOnYou } from "./pages/Home";
import { NewTask } from "./pages/NewTask";
import { Task } from "./pages/Task";
import { Tasks } from "./pages/Tasks";
import { Automations } from "./pages/Automations";
import { Integrations } from "./pages/Integrations";
import { ActivityPage } from "./pages/Activity";
import { Settings } from "./pages/Settings";
import { Evaluation, Runners, Secrets } from "./pages/NotYet";

function Item({ to, children, count, end }: { to: string; children: ReactNode; count?: number; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? "nav active" : "nav")}>
      {children}
      {count ? <span className="count">{count}</span> : null}
    </NavLink>
  );
}

function Sidebar() {
  const { client, settings } = useConnection();
  const blocked = useQuery({
    queryKey: ["tasks", "blocked"],
    queryFn: () => client!.tasks({ states: ["BLOCKED"], limit: 100 }),
    enabled: !!client,
    refetchInterval: 3000,
  });
  const version = useQuery({
    queryKey: ["version"],
    queryFn: () => client!.version(),
    enabled: !!client,
    refetchInterval: 15_000,
  });
  const count = waitingOnYou(blocked.data ?? []).length;
  return (
    <nav aria-label="Main" className="side">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          o
        </span>
        ofr control
      </div>
      <Link to="/new" className="new">
        New task
      </Link>
      <div className="group">Work</div>
      <Item to="/" end count={count}>
        Inbox
      </Item>
      <Item to="/tasks">Tasks</Item>
      <div className="group">Factories</div>
      <Item to="/factories">Factories</Item>
      <Item to="/automations">Automations</Item>
      <Item to="/integrations">Integrations</Item>
      <div className="group">ofrd</div>
      <Item to="/runners">Runners</Item>
      <Item to="/secrets">Secrets</Item>
      <Item to="/evaluation">Evaluation</Item>
      <Item to="/activity">Activity</Item>
      <Item to="/settings">Settings</Item>
      <div className="grow" />
      <Link to="/settings" className="status">
        <span className={version.isError ? "dot off" : "dot"} aria-hidden="true" />
        {version.isError ? "ofrd unreachable" : `ofrd ${settings?.host.replace(/^https?:\/\//, "") || "this origin"}`}
      </Link>
    </nav>
  );
}

export function App() {
  const { client } = useConnection();
  if (!client)
    return (
      <div className="connect">
        <Connect />
      </div>
    );
  return (
    <div className="shell">
      <Sidebar />
      <main className="content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/tasks/:id" element={<Task />} />
          <Route path="/new" element={<NewTask />} />
          <Route path="/factories" element={<Factories />} />
          <Route path="/factories/:name" element={<Factory />} />
          <Route path="/automations" element={<Automations />} />
          <Route path="/integrations" element={<Integrations />} />
          <Route path="/runners" element={<Runners />} />
          <Route path="/secrets" element={<Secrets />} />
          <Route path="/evaluation" element={<Evaluation />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
