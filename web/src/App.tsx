import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  PanelLeft, Menu, X,
  Disc,
  Info,
  LayoutDashboard,
  LogOut,
  Monitor,
  MonitorPlay,
  Moon,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Settings as SettingsIcon,
  ShieldAlert,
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
  DashboardData, Metrics,
  DiskImage,
  Host,
  MulticastDefaults,
  MulticastSession,
  NetInterfaceInfo,
  NotifyKind,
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
  const [compact, setCompact] = useState(localStorage.getItem("mist_nav")==="compact");
  const [menu, setMenu] = useState(false);
  const [jump,setJump]=useState<{tab:Tab;name:string}|null>(null);
  const [globalQuery, setGlobalQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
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
  const [toast, setToast] = useState<{ msg: string; kind: NotifyKind } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("mist_theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const notify = useCallback((msg: string, kind: NotifyKind = "success") => {
    setToast({ msg, kind });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 4500);
  }, []);

  const loadAuth = useCallback(async () => {
    const me = await api.authMe();
    setAuth(me);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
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
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to refresh data", "error");
    }
  }, [notify]);

  useEffect(() => {
    void loadAuth();
  }, [loadAuth]);

  useEffect(() => {
    if (!auth?.authenticated) return;
    void refreshAll();
    const timer = window.setInterval(() => {
      void refreshAll();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [auth?.authenticated, refreshAll]);

  const handleWSEvent = useCallback((ev: WSEvent) => {
    if(ev.type==="sample"){
      const {metrics,point}=ev.payload as {metrics:Metrics;point:BandwidthPoint};
      setDashboard(prev=>prev?{...prev,metrics}:prev);
      setBandwidth(prev=>[...prev.slice(-59),point]);
    } else if (ev.type === "task_update") {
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
        ...hosts.filter((h) => h.name.toLowerCase().includes(q) || h.primary_mac.includes(q) || h.nics?.some(n=>n.mac_address.includes(q.replaceAll("-",":"))) || h.ip_address.includes(q)).slice(0, 4).map((h) => ({ name:h.name, label: `Host: ${h.name} (${h.primary_mac})`, tab: "hosts" as Tab })),
        ...rooms.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 3).map((r) => ({ name:r.name, label: `Room: ${r.name}`, tab: "rooms" as Tab })),
        ...images.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 3).map((i) => ({ name:i.name, label: `Image: ${i.name}`, tab: "images" as Tab })),
      ]
    : [];

  return (
    <div className={`console min-h-screen flex bg-slate-50 dark:bg-[#0a111c] ${compact?"compact":""} ${menu?"show-nav":""}`}>
      {menu && <button className="lg:hidden fixed inset-0 z-30 bg-black/40" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
      <aside className="mist-nav">
        <div className="mist-brand">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#27c4b8"/><path d="M7 21V11l9 8 9-8v10M11 8l5 4 5-4" stroke="#092432" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
          <strong>Mist</strong>
          <button className="lg:hidden ml-auto" onClick={()=>setMenu(false)} aria-label="Close"><X size={17}/></button>
        </div>

        <nav className="flex-1 p-3 space-y-5 overflow-y-auto">
          {navGroups.map((group) => (
            <div key={group.title}>
              <div className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                {group.title}
              </div>
              <div className="space-y-0.5 flex lg:block overflow-x-auto gap-1">
                {group.items.filter(item=>item.id!=="settings"||auth.user?.role==="admin").map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      title={item.label} onClick={() => {setTab(item.id);setJump(null);setMenu(false)}}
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
              <div className="text-[11px] text-slate-400 capitalize">{auth.user?.role}</div>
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
          <button aria-label="Toggle navigation" className="hidden lg:block" onClick={()=>{localStorage.setItem("mist_nav",compact?"full":"compact");setCompact(!compact)}}><PanelLeft size={18}/></button>
          <button aria-label="Open navigation" className="lg:hidden" onClick={()=>setMenu(true)}><Menu size={19}/></button>
          <div className="relative w-full max-w-md mr-auto">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={searchInputRef}
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              onKeyDown={e=>{if(e.key==="Escape")setGlobalQuery("");if(e.key==="Enter"&&quickMatches[0]){setJump(quickMatches[0]);setTab(quickMatches[0].tab);setGlobalQuery("")}}}
              placeholder="Jump to host, MAC, room, or image..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 pl-9 pr-14 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <span className="hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-slate-400 border border-slate-300 dark:border-slate-700 rounded px-1">
              Ctrl K
            </span>
            {quickMatches.length > 0 && (
              <div className="absolute left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl py-1 z-50">
                {quickMatches.map((m, idx) => (
                  <button
                    key={idx}
                    onClick={() => { setTab(m.tab); setJump(m); setGlobalQuery(""); }}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => void refreshAll()}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Refresh all data"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-800 px-2.5 py-1 text-[11px] font-medium">
              <span className={`h-2 w-2 rounded-full ${wsConnected ? "bg-emerald-500" : "bg-amber-500"}`} />
              {wsConnected ? "Connected" : "Reconnecting"}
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

        <main className="flex-1 p-5 md:p-8 max-w-[1650px] w-full mx-auto">
          {toast && (
            <div
              className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-md ${
                toast.kind === "error"
                  ? "border-rose-500/40 bg-rose-950/90 text-rose-200"
                  : toast.kind === "info"
                    ? "border-sky-500/40 bg-sky-950/90 text-sky-200"
                    : "border-emerald-500/40 bg-emerald-950/90 text-emerald-200"
              }`}
            >
              {toast.kind === "error" ? (
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              ) : toast.kind === "info" ? (
                <Info className="w-4 h-4 text-sky-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{toast.msg}</span>
            </div>
          )}

          {jump?.tab===tab && <button className="mb-3 text-xs inline-flex gap-2 items-center" onClick={()=>setJump(null)}>Showing {jump.name} <X size={14}/></button>}
          {tab === "dashboard" && (
            <Dashboard admin={auth.user?.role==="admin"}
              data={dashboard}
              tasks={tasks}
              multicasts={multicasts}
              images={images}
              bandwidth={bandwidth}
              auditLogs={auditLogs}
              onNavigate={(t) => {setJump(null);setTab(t as Tab)}}
            />
          )}
          {tab === "rooms" && (
            <Rooms
              rooms={jump?.tab==="rooms"?rooms.filter(r=>r.name===jump.name):rooms}
              images={images}
              interfaces={interfaces}
              mcastDefaults={mcastDefaults}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === "hosts" && (
            <Hosts key={jump?.name ?? ""} interfaces={interfaces} defaults={mcastDefaults}
              hosts={jump?.tab==="hosts"?hosts.filter(h=>h.name===jump.name):hosts}
              rooms={rooms}
              images={images}
              snapins={snapins}
              tasks={tasks}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === "images" && <Images images={jump?.tab==="images"?images.filter(i=>i.name===jump.name):images} onRefresh={refreshAll} onNotify={notify} />}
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
          {tab === "settings" && auth.user?.role==="admin" && <Settings interfaces={interfaces} onNotify={notify} />}
        </main>
      </div>
    </div>
  );
}

export default App;
