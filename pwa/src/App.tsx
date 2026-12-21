import { useState, useEffect, useCallback } from "react";
import { isConfigured } from "./github";
import { Setup } from "./components/Setup";
import { Sidebar } from "./components/Sidebar";
import { TaskList } from "./components/TaskList";
import { TaskDetail } from "./components/TaskDetail";
import { ShoppingList } from "./components/ShoppingList";
import { MealPlan } from "./components/MealPlan";
import { Recipes } from "./components/Recipes";
import { Pantry } from "./components/Pantry";
import { useTasks } from "./hooks/useTasks";
import type { Task } from "./types";
import styles from "./App.module.css";

export type View = "today" | "overdue" | "all" | "shopping" | "meals" | "recipes" | "pantry" | { list: string };

export default function App() {
  const [configured, setConfigured] = useState(isConfigured());
  const [view, setView] = useState<View>("today");
  const [selected, setSelected] = useState<Task | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [editingConnection, setEditingConnection] = useState(false);
  const { tasks, loading, error, refresh, completeTask, updateTask, addTask, deleteTask, removeList } = useTasks();

  useEffect(() => {
    if (configured) refresh();
  }, [configured]);

  const visibleTasks = tasks.filter((t) => {
    const today = new Date().toISOString().split("T")[0];
    if (view === "today") return t.status === "pending" && t.due && t.due <= today;
    if (view === "overdue") return t.status === "pending" && t.due && t.due < today;
    if (view === "all") return t.status !== "complete";
    if (typeof view === "object") return t.list === view.list && t.status !== "complete";
    return true;
  });

  const lists = [...new Set(tasks.map((t) => t.list))].sort();

  const handleComplete = useCallback(async (task: Task) => {
    await completeTask(task);
    if (selected?.id === task.id) setSelected(null);
  }, [completeTask, selected]);

  const handleDelete = useCallback(async (task: Task) => {
    await deleteTask(task);
    if (selected?.id === task.id) setSelected(null);
  }, [deleteTask, selected]);

  // A list can be removed once nothing in it is still open.
  const listTasks = typeof view === "object" ? tasks.filter((t) => t.list === view.list) : [];
  const removableList =
    typeof view === "object" && listTasks.length > 0 && listTasks.every((t) => t.status === "complete")
      ? view.list
      : null;

  // TaskList asks for confirmation and shows any error.
  const handleRemoveList = async () => {
    if (!removableList) return;
    await removeList(removableList, listTasks);
    setView("today");
  };

  if (!configured) {
    return <Setup onConfigured={() => setConfigured(true)} />;
  }

  if (editingConnection) {
    return (
      <Setup
        // Reload so every view starts fresh against the (possibly different) repo.
        onConfigured={() => window.location.reload()}
        onCancel={() => setEditingConnection(false)}
      />
    );
  }

  return (
    <div className={styles.layout}>
      {sidebarOpen && (
        <div className={styles.overlay} onClick={() => setSidebarOpen(false)} />
      )}
      <Sidebar
        view={view}
        onViewChange={(v) => { setView(v); setSidebarOpen(false); if (v === "shopping" || v === "meals" || v === "recipes" || v === "pantry") setSelected(null); }}
        lists={lists}
        tasks={tasks}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onOpenSettings={() => { setSidebarOpen(false); setEditingConnection(true); }}
      />
      <main className={styles.main}>
        {view === "shopping" ? (
          <ShoppingList onToggleSidebar={() => setSidebarOpen((o) => !o)} />
        ) : view === "meals" ? (
          <MealPlan onToggleSidebar={() => setSidebarOpen((o) => !o)} />
        ) : view === "recipes" ? (
          <Recipes onToggleSidebar={() => setSidebarOpen((o) => !o)} />
        ) : view === "pantry" ? (
          <Pantry onToggleSidebar={() => setSidebarOpen((o) => !o)} />
        ) : (
          <TaskList
            tasks={visibleTasks}
            loading={loading}
            error={error}
            view={view}
            onSelect={setSelected}
            selectedId={selected?.id}
            onComplete={handleComplete}
            onRefresh={refresh}
            onAddTask={addTask}
            removable={removableList ? { completed: listTasks.length, remove: handleRemoveList } : undefined}
            onToggleSidebar={() => setSidebarOpen((o) => !o)}
          />
        )}
      </main>
      {selected && (
        <div className={styles.detailOverlay} onClick={() => setSelected(null)} />
      )}
      {selected && (
        <TaskDetail
          key={selected.id}
          task={selected}
          onClose={() => setSelected(null)}
          onUpdate={async (updated) => {
            await updateTask(updated);
            setSelected(updated);
          }}
          onComplete={handleComplete}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}
