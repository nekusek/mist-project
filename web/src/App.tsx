import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CalendarClock,
  Cloud,
  Disc,
  LayoutDashboard,
  LogOut,
  Monitor,
  MonitorPlay,
  Moon,
  ScrollText,
  Search,
  Server,
  Settings as SettingsIcon,
  Sun,
  Terminal,
} from "lucide-react";
import { api } from "./api/client";
import { useMistWS } from "./api/useMistWS";
import { AuthGate } from "./components/AuthGate";
import { AuditLogs } from "./pages/AuditLogs";
import { Dashboard } from "./pages/Dashboard";
import { Hosts } from "./pages/Hosts";
import { Images } from "./pages/Images";
import { PXEMenu } from "./pages/PXEMenu";
import { Rooms } from "./pages/Rooms";
import { Scheduler } from "./pages/Scheduler";
import { Settings } from "./pages/Settings";
import { Snapins } from "./pages/Snapins";
import { Tasks } from "./pages/Tasks";
import type {
  AuditLog,
  AuthState,
  BandwidthPoint,
  DashboardData,
  DiskImage,
  Host,
  MulticastDefaults,
  MulticastSession,
  NetInterfaceInfo,
  Room,
  ScheduledTask,
  Snapin,
  Task,
  WSEvent,
} from "./types";

type Tab = "dashboard" | "rooms" | "hosts" | "images" | "snapins" | "tasks" | "scheduler" | "pxe" | "audit" | "settings";

export function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [globalQuery, setGlobalQuery] = useState("");
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("mist_theme");
    if (saved) return saved === "dark";
    return true;
  });

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [images, setImages] = useState<DiskImage[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [multicasts, setMulticasts] = useState<MulticastSession[]>([]);
  const [snapins, setSnapins] = useState<Snapin[]>([]);
  const [schedules, setSchedules] = useState<ScheduledTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [bandwidth, setBandwidth] = useState<BandwidthPoint[]>([]);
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
    const [d, rm, hs, im, tk, mc, sn, sc, au, bw, ifaces, st] = await Promise.all([
      api.dashboard(),
      api.listRooms(),
      api.listHosts(),
      api.listImages(),
      api.listTasks(),
      api.listMulticast(),
      api.listSnapins(),
      api.listSchedules(),
      api.listAuditLogs(),
      api.bandwidth(),
      api.interfaces(),
      api.settings(),
    ]);
    setDashboard(d);
    setRooms(rm ?? []);
    setHosts(hs ?? []);
    setImages(im ?? []);
    setTasks(tk ?? []);
    setMulticasts(mc ?? []);
    setSnapins(sn ?? []);
    setSchedules(sc ?? []);
    setAuditLogs(au ?? []);
    setBandwidth(bw ?? []);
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
      if (updated.speed_bps > 0) {
        setBandwidth((prev) => [...prev.slice(-59), { ts: Math.floor(Date.now() / 1000), bps: updated.speed_bps }]);
      }
    } else if (ev.type === "multicast_update") {
      const updated = ev.payload as MulticastSession;
      setMulticasts((prev) => {
        const exists = prev.some((m) => m.id === updated.id);
        return exists ? prev.map((m) => (m.id === updated.id ? updated : m)) : [updated, ...prev];
      });
      if (updated.speed_bps > 0) {
        setBandwidth((prev) => [...prev.slice(-59), { ts: Math.floor(Date.now() / 1000), bps: updated.speed_bps }]);
      }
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
        Loading Mist Project Console...
      </div>
    );
  }

  if (!auth.authenticated || auth.setup_required) {
    return <AuthGate auth={auth} onAuthenticated={loadAuth} />;
  }

  const navGroups: { title: string; items: { id: Tab; label: string; icon: typeof LayoutDashboard }[] }[] = [
    {
      title: "Overview",
      items: [{ id: "dashboard", label: "Dashboard", icon: LayoutDashboard }],
    },
    {
      title: "Infrastructure",
      items: [
        { id: "rooms", label: "Rooms & Labs", icon: Server },
        { id: "hosts", label: "Hosts", icon: Monitor },
        { id: "images", label: "Disk Images", icon: Disc },
        { id: "snapins", label: "Snapins & Scripts", icon: Terminal },
      ],
    },
    {
      title: "Operations",
      items: [
        { id: "tasks", label: "Tasks & Multicast", icon: Activity },
        { id: "scheduler", label: "Task Scheduler", icon: CalendarClock },
      ],
    },
    {
      title: "System",
      items: [
        { id: "pxe", label: "PXE Boot Studio", icon: MonitorPlay },
        { id: "audit", label: "Audit & Reports", icon: ScrollText },
        { id: "settings", label: "Settings & Users", icon: SettingsIcon },
      ],
    },
  ];

  const activeCount =
    tasks.filter((t) => t.status === "pending" || t.status === "active").length +
    multicasts.filter((m) => m.status === "waiting" || m.status === "running").length;

  const q = globalQuery.trim().toLowerCase();
  const quickMatches = q
    ? [
        ...hosts.filter((h) => h.name.toLowerCase().includes(q) || h.primary_mac.toLowerCase().includes(q)).slice(0, 4).map((h) => ({ label: `Host: ${h.name} (${h.primary_mac})`, tab: "hosts" as Tab })),
        ...rooms.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 3).map((r) => ({ label: `Room: ${r.name}`, tab: "rooms" as Tab })),
        ...images.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 3).map((i) => ({ label: `Image: ${i.name}`, tab: "images" as Tab })),
      ]
    : [];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-[#070b14]">
      <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0c1220] flex flex-col">
        <div className="p-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800/80">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-indigo-500/20">
            <Cloud className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-sm tracking-tight">Mist Project</div>
            <div className="text-[11px] text-slate-500 font-mono">{auth.version} • FOG Core</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-5 overflow-y-auto">
          {navGroups.map((group) => (
            <div key={group.title}>
              <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                {group.title}
              </div>
              <div className="space-y-0.5 flex lg:block overflow-x-auto gap-1">
                {group.items.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                        active
                          ? "bg-indigo-600 text-white shadow-sm shadow-indigo-500/25"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                      {item.id === "tasks" && activeCount > 0 && (
                        <span className="ml-auto rounded-full bg-sky-500 text-white text-[10px] px-1.5 py-0.2 font-bold">
                          {activeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="h-7 w-7 rounded-lg bg-indigo-500/15 text-indigo-500 font-bold flex items-center justify-center uppercase">
              {auth.user?.username?.[0] ?? "A"}
            </span>
            <div className="leading-tight">
              <div className="font-semibold text-xs">{auth.user?.username}</div>
              <div className="text-[10px] text-slate-500">Administrator</div>
            </div>
          </div>
          <button
            onClick={async () => {
              await api.authLogout();
              await loadAuth();
            }}
            className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 border-b border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-[#0c1220]/80 backdrop-blur-md px-5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="relative w-full max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Jump to host, MAC, room, or image..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {quickMatches.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl py-1 z-50">
                {quickMatches.map((m, idx) => (
                  <button
                    key={idx}
                    onClick={() => { setTab(m.tab); setGlobalQuery(""); }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-800 px-2.5 py-1 text-[11px] font-medium">
              <span className={`h-2 w-2 rounded-full ${wsConnected ? "bg-emerald-500" : "bg-amber-500"}`} />
              {wsConnected ? "Live Stream" : "Reconnecting"}
            </span>
            <button
              onClick={() => setDark((d) => !d)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Toggle theme"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 md:p-8 max-w-[1440px] w-full mx-auto">
          {toast && (
            <div className="mb-5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-2.5 text-sm text-indigo-700 dark:text-indigo-300">
              {toast}
            </div>
          )}

          {tab === "dashboard" && (
            <Dashboard
              data={dashboard}
              tasks={tasks}
              multicasts={multicasts}
              images={images}
              bandwidth={bandwidth}
              auditLogs={auditLogs}
              onNavigate={(t) => setTab(t as Tab)}
            />
          )}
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
          {tab === "snapins" && <Snapins snapins={snapins} onRefresh={refreshAll} onNotify={notify} />}
          {tab === "tasks" && <Tasks tasks={tasks} multicasts={multicasts} onRefresh={refreshAll} onNotify={notify} />}
          {tab === "scheduler" && (
            <Scheduler
              schedules={schedules}
              rooms={rooms}
              hosts={hosts}
              images={images}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === "pxe" && <PXEMenu onNotify={notify} />}
          {tab === "audit" && <AuditLogs logs={auditLogs} />}
          {tab === "settings" && <Settings interfaces={interfaces} onNotify={notify} />}
        </main>
      </div>
    </div>
  );
}

export default App;
