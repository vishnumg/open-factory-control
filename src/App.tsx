import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from "react-router";
import { useConnection } from "./connection";
import { useNotifications } from "./notify";
import { Activity } from "./pages/Activity";
import { Automations } from "./pages/Automations";
import { Connect } from "./pages/Connect";
import { Factories, Factory } from "./pages/Factories";
import { Home } from "./pages/Home";
import { NewTask } from "./pages/NewTask";
import { Settings } from "./pages/Settings";
import { Task } from "./pages/Task";
import { Tasks } from "./pages/Tasks";
import { waitingOnYou } from "./components/bits";

/** How many tasks wait on you: open gates and decisions. */
function useWaitingCount(): number {
  const { client } = useConnection();
  const blocked = useQuery({
    queryKey: ["tasks", "blocked"],
    queryFn: () => client!.tasks({ states: ["BLOCKED"], limit: 100 }),
    enabled: !!client,
    refetchInterval: 3000,
  });
  return blocked.data?.filter(waitingOnYou).length ?? 0;
}

function Nav({ to, label, count, end }: { to: string; label: string; count?: number; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => (isActive ? "nav active" : "nav")}>
      {label}
      {count ? <span className="count">{count}</span> : null}
    </NavLink>
  );
}

function Sidebar({ waiting }: { waiting: number }) {
  const { settings, client } = useConnection();
  const version = useQuery({ queryKey: ["version"], queryFn: () => client!.version(), enabled: !!client, refetchInterval: 15_000 });
  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <span className="logo">o</span>ofr control
      </div>
      <Link to="/new" className="new">
        New task <kbd>N</kbd>
      </Link>
      <div className="group">Work</div>
      <Nav to="/" end label="Home" count={waiting} />
      <Nav to="/tasks" label="Tasks" />
      <div className="group">Configure</div>
      <Nav to="/factories" label="Factories" />
      <Nav to="/automations" label="Automations" />
      <div className="group">System</div>
      <Nav to="/activity" label="Activity" />
      <Nav to="/settings" label="Settings" />
      <div className="spacer" />
      <Link to="/settings" className="conn">
        <span className={version.isError ? "dot bad" : "dot"} />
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

function Connected() {
  const waiting = useWaitingCount();
  useNotifications();
  useNewTaskKey();
  useEffect(() => {
    document.title = waiting ? `(${waiting}) ofr control` : "ofr control";
  }, [waiting]);
  return (
    <div className="shell">
      <Sidebar waiting={waiting} />
      <div className="content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/tasks/:id" element={<Task />} />
          <Route path="/new" element={<NewTask />} />
          <Route path="/factories" element={<Factories />} />
          <Route path="/factories/:name" element={<Factory />} />
          <Route path="/automations" element={<Automations />} />
          <Route path="/activity" element={<Activity />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  );
}

export function App() {
  const { client } = useConnection();
  if (!client) return <Connect />;
  return <Connected />;
}
