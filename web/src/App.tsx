import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Cloud,
  Disc,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  Server,
  Settings as SettingsIcon,
  Sun,
} from "lucide-react";
import { api } from "./api/client";
import { useMistWS } from "./api/useMistWS";
import { AuthGate } from "./components/AuthGate";
import { Dashboard } from "./pages/Dashboard";
import { Hosts } from "./pages/Hosts";
import { Images } from "./pages/Images";
import { Rooms } from "./pages/Rooms";
import { Settings } from "./pages/Settings";
import { Tasks } from "./pages/Tasks";
import type {
  AuthState,
  DashboardData,
  DiskImage,
  Host,
  MulticastDefaults,
  MulticastSession,
  NetInterfaceInfo,
  Room,
  Task,
  WSEvent,
} from "./types";

type Tab = "dashboard" | "rooms" | "hosts" | "images" | "tasks" | "settings";

export function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("mist_theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [images, setImages] = useState<DiskImage[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [multicasts, setMulticasts] = useState<MulticastSession[]>([]);
  const [interfaces, setInterfaces] = useState<NetInterfaceInfo[]>([]);
  const [mcastDefaults, setMcastDefaults] = useState<MulticastDefaults | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("mist_theme", dark ? "dark" : "light");
  }, [dark]);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 4000);
  };

  const loadAuth = useCallback(async () => {
    const me = await api.authMe();
    setAuth(me);
  }, []);

  const refreshAll = useCallback(async () => {
    const [d, rm, hs, im, tk, mc, ifaces, st] = await Promise.all([
      api.dashboard(),
      api.listRooms(),
      api.listHosts(),
      api.listImages(),
      api.listTasks(),
      api.listMulticast(),
      api.interfaces(),
      api.settings(),
    ]);
    setDashboard(d);
    setRooms(rm ?? []);
    setHosts(hs ?? []);
    setImages(im ?? []);
    setTasks(tk ?? []);
    setMulticasts(mc ?? []);
    setInterfaces(ifaces ?? []);
    setMcastDefaults(st.multicast_defaults);
  }, []);

  useEffect(() => {
    void loadAuth();
  }, [loadAuth]);

  useEffect(() => {
    if (auth?.authenticated) {
      void refreshAll();
    }
  }, [auth?.authenticated, refreshAll]);

  const handleWSEvent = useCallback((ev: WSEvent) => {
    if (ev.type === "task_update") {
      const updated = ev.payload as Task;
      setTasks((prev) => {
        const exists = prev.some((t) => t.id === updated.id);
        return exists ? prev.map((t) => (t.id === updated.id ? updated : t)) : [updated, ...prev];
      });
    } else if (ev.type === "multicast_update") {
      const updated = ev.payload as MulticastSession;
      setMulticasts((prev) => {
        const exists = prev.some((m) => m.id === updated.id);
        return exists ? prev.map((m) => (m.id === updated.id ? updated : m)) : [updated, ...prev];
      });
    } else if (ev.type === "host_seen") {
      const updated = ev.payload as Host;
      setHosts((prev) => {
        const exists = prev.some((h) => h.id === updated.id);
        return exists ? prev.map((h) => (h.id === updated.id ? updated : h)) : [updated, ...prev];
      });
    }
  }, []);

  const wsConnected = useMistWS(Boolean(auth?.authenticated), handleWSEvent);

  if (!auth) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">
        Loading Mist Project...
      </div>
    );
  }

  if (!auth.authenticated || auth.setup_required) {
    return <AuthGate auth={auth} onAuthenticated={loadAuth} />;
  }

  const navItems: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "rooms", label: "Rooms / Labs", icon: Server },
    { id: "hosts", label: "Hosts", icon: Monitor },
    { id: "images", label: "Images", icon: Disc },
    { id: "tasks", label: "Tasks & Multicast", icon: Activity },
    { id: "settings", label: "Settings", icon: SettingsIcon },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
        <div className="p-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          <div className="h-9 w-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-sm leading-tight">Mist Project</div>
            <div className="text-[11px] text-slate-500 font-mono">{auth.version}</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 flex md:block overflow-x-auto">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <span className={`h-2 w-2 rounded-full ${wsConnected ? "bg-emerald-500" : "bg-amber-500"}`} />
            {wsConnected ? "Live WS" : "Reconnecting"}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setDark((d) => !d)}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Toggle theme"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={async () => {
                await api.authLogout();
                await loadAuth();
              }}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-rose-500 cursor-pointer"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto">
        {toast && (
          <div className="mb-4 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-sm text-indigo-700 dark:text-indigo-300">
            {toast}
          </div>
        )}

        {tab === "dashboard" && <Dashboard data={dashboard} tasks={tasks} multicasts={multicasts} />}
        {tab === "rooms" && (
          <Rooms
            rooms={rooms}
            images={images}
            interfaces={interfaces}
            mcastDefaults={mcastDefaults}
            onRefresh={refreshAll}
            onNotify={notify}
          />
        )}
        {tab === "hosts" && (
          <Hosts hosts={hosts} rooms={rooms} images={images} onRefresh={refreshAll} onNotify={notify} />
        )}
        {tab === "images" && <Images images={images} onRefresh={refreshAll} onNotify={notify} />}
        {tab === "tasks" && (
          <Tasks tasks={tasks} multicasts={multicasts} onRefresh={refreshAll} onNotify={notify} />
        )}
        {tab === "settings" && <Settings interfaces={interfaces} onNotify={notify} />}
      </main>
    </div>
  );
}

export default App;
