import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { NavLink, Link, Navigate, Route, Routes, useNavigate } from "react-router";
import { useNotifications } from "./notify";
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
import { SlackSetup } from "./pages/SlackSetup";
import { ActivityPage } from "./pages/Activity";
import { Settings } from "./pages/Settings";
import { Runners } from "./pages/NotYet";
import { Evaluation } from "./pages/Evaluation";
import { BenchmarkRun } from "./pages/BenchmarkRun";
import { FactoryFiles } from "./pages/FactoryFiles";
import { AutomationEdit } from "./pages/AutomationEdit";
import { Secrets } from "./pages/Secrets";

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
  useEffect(() => {
    document.title = count ? `(${count}) ofr control` : "ofr control";
  }, [count]);
  return (
    <nav aria-label="Main" className="side">
      <div className="brand">
        <span className="logo" aria-hidden="true">
          o
        </span>
        ofr control
      </div>
      <Link to="/new" className="new">
        New task <kbd>N</kbd>
      </Link>
      <div className="group">Work</div>
      <Item to="/" end count={count}>
        Home
      </Item>
      <Item to="/tasks">Tasks</Item>
      <div className="group">Configure</div>
      <Item to="/factories">Factories</Item>
      <Item to="/automations">Automations</Item>
      <Item to="/integrations">Integrations</Item>
      <div className="group">System</div>
      <Item to="/secrets">Secrets</Item>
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

/** N opens New task, unless you are typing somewhere. */
function useNewTaskKey() {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      e.preventDefault();
      navigate("/new");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
}

/** Behaviour that only runs while connected. */
function Background() {
  useNotifications();
  useNewTaskKey();
  return null;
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
      <Background />
      <Sidebar />
      <main className="content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/tasks/:id" element={<Task />} />
          <Route path="/new" element={<NewTask />} />
          <Route path="/factories" element={<Factories />} />
          <Route path="/factories/:name" element={<Factory />} />
          <Route path="/factories/:name/files" element={<FactoryFiles />} />
          <Route path="/automations" element={<Automations />} />
          <Route path="/automations/new" element={<AutomationEdit />} />
          <Route path="/automations/:factory/:name" element={<AutomationEdit />} />
          <Route path="/integrations" element={<Integrations />} />
          <Route path="/integrations/slack" element={<SlackSetup />} />
          <Route path="/integrations/slack/:factory" element={<Navigate to="/integrations/slack" replace />} />
          <Route path="/sandboxes" element={<Runners />} />
          <Route path="/runners" element={<Navigate to="/sandboxes" replace />} />
          <Route path="/secrets" element={<Secrets />} />
          <Route path="/evaluation" element={<Evaluation />} />
          <Route path="/evaluation/benchmarks/:id" element={<BenchmarkRun />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
