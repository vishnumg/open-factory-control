import { useQuery } from "@tanstack/react-query";
import { NavLink, Navigate, Route, Routes } from "react-router";
import { useConnection } from "./connection";
import { Connect } from "./pages/Connect";
import { Factories, Factory } from "./pages/Factories";
import { Home } from "./pages/Home";
import { NewTask } from "./pages/NewTask";
import { Task } from "./pages/Task";
import { Tasks } from "./pages/Tasks";

function Header() {
  const { client, settings, disconnect } = useConnection();
  const waiting = useQuery({
    queryKey: ["tasks", "blocked"],
    queryFn: () => client!.tasks({ states: ["BLOCKED"], limit: 100 }),
    enabled: !!client,
    refetchInterval: 3000,
  });
  const count = waiting.data?.filter((t) => t.questions?.some((q) => q.answer === undefined)).length ?? 0;
  return (
    <header className="top">
      <span className="brand">ofr control</span>
      <nav>
        <NavLink to="/" end>
          Home{count > 0 && <span className="count">{count}</span>}
        </NavLink>
        <NavLink to="/tasks">Tasks</NavLink>
        <NavLink to="/new">New task</NavLink>
        <NavLink to="/factories">Factories</NavLink>
      </nav>
      <span className="conn">
        <span className="muted">{settings?.host || "this origin"}</span>{" "}
        <button type="button" className="link" onClick={disconnect}>
          Disconnect
        </button>
      </span>
    </header>
  );
}

export function App() {
  const { client } = useConnection();
  if (!client) return <Connect />;
  return (
    <>
      <Header />
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/tasks/:id" element={<Task />} />
          <Route path="/new" element={<NewTask />} />
          <Route path="/factories" element={<Factories />} />
          <Route path="/factories/:name" element={<Factory />} />
          <Route path="/settings" element={<Connect />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
