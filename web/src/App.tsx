import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Disc3,
  Download,
  FileUp,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Monitor,
  PlusCircle,
  Package,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ScrollText,
  HardDrive,
  Wrench,
  Upload,
  X,
} from "lucide-react";
import { initialLanguage, tr, type Language } from "./i18n";
import { Brand, Preferences } from "./components/Brand";
import { api } from "./api/client";
import { useMistWS } from "./api/useMistWS";
import { AuthGate } from "./components/AuthGate";
import { AuditLogs } from "./pages/AuditLogs";
import { Dashboard } from "./pages/Dashboard";
import { Hosts, type HostAction } from "./pages/Hosts";
import { Images } from "./pages/Images";
import { Scheduler } from "./pages/Scheduler";
import { Configuration } from "./pages/Configuration";
import { Snapins } from "./pages/Snapins";
import { Tasks } from "./pages/Tasks";
import type {
  AuditLog,
  AuthState,
  BandwidthPoint,
  DashboardData,
  Metrics,
  DiskImage,
  Host,
  HostGroup,
  SettingsResponse,
  MulticastSession,
  NetInterfaceInfo,
  NotifyKind,
  ScheduledTask,
  Snapin,
  Task,
  WSEvent,
} from "./types";

type Tab =
  | "dashboard"
  | "hosts"
  | "images"
  | "snapins"
  | "tasks"
  | "scheduler"
  | "audit"
  | "configuration";

export function App() {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [showSessions, setShowSessions] = useState(false);
  const [intent, setIntent] = useState<HostAction>();
  const [visit, setVisit] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [jump, setJump] = useState<{ tab: Tab; name: string } | null>(null);
  const [compact, setCompact] = useState(() => window.innerWidth < 650);
  useEffect(() => {
    const update = () => setCompact(window.innerWidth < 650);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const [globalQuery, setGlobalQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("mist_classic_theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);

  const [groups, setGroups] = useState<HostGroup[]>([]);
  const [hosts, setHosts] = useState<Host[]>([]);
  const [images, setImages] = useState<DiskImage[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [multicasts, setMulticasts] = useState<MulticastSession[]>([]);
  const [snapins, setSnapins] = useState<Snapin[]>([]);
  const [schedules, setSchedules] = useState<ScheduledTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [bandwidth, setBandwidth] = useState<BandwidthPoint[]>([]);
  const [interfaces, setInterfaces] = useState<NetInterfaceInfo[]>([]);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: NotifyKind } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("mist_classic_theme", dark ? "dark" : "light");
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
      const [d, hs, im, tk, mc, sn, sc, au, bw, ifaces, st, gs] = await Promise.all([
        api.dashboard(),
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
        api.listGroups(),
      ]);
      setGroups(gs);
      setDashboard(d);
      setHosts(hs ?? []);
      setImages(im ?? []);
      setTasks(tk ?? []);
      setMulticasts(mc ?? []);
      setSnapins(sn ?? []);
      setSchedules(sc ?? []);
      setAuditLogs(au ?? []);
      setBandwidth(bw ?? []);
      setInterfaces(ifaces ?? []);
      setSettings(st);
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
    if (ev.type === "sample") {
      const { metrics, point } = ev.payload as { metrics: Metrics; point: BandwidthPoint };
      setDashboard((prev) => (prev ? { ...prev, metrics } : prev));
      setBandwidth((prev) => [...prev.slice(-59), point]);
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

  const preferences = {
    language,
    onLanguage: (next: Language) => {
      document.documentElement.lang = next;
      localStorage.setItem("mist_language", next);
      setLanguage(next);
    },
    dark,
    onTheme: () => setDark((d) => !d),
  };
  if (!auth) return <div className="blank">{tr("Connecting to Mist…")}</div>;
  if (!auth.authenticated || auth.setup_required)
    return <AuthGate {...preferences} auth={auth} onAuthenticated={loadAuth} />;

  const admin = auth.user?.role === "admin";
  const nav = [
    ["dashboard", "Overview", LayoutDashboard],
    ["hosts", "Computers", Monitor],
    ["images", "Disk images", HardDrive],
    ["tasks", "Tasks", ListChecks],
    ["scheduler", "Schedule", CalendarClock],
    ["snapins", "Snapins", Package],
    ["configuration", "Mist Configuration", Wrench],
    ["audit", "Activity log", ScrollText],
  ] as const;
  const actions = [
    ["hosts", "new", "Add host", PlusCircle],
    ["images", "new", "Create image", Disc3],
    ["hosts", "deploy", "Deploy image", Download],
    ["hosts", "capture", "Capture image", Upload],
    ["hosts", "multicast", "Start multicast", Radio],
    ["hosts", "import", "Import hosts", FileUp],
  ] as const;
  const activeCount = tasks.filter((t) => ["pending", "active"].includes(t.status)).length;
  function navigate(next: Tab, action?: HostAction, name?: string) {
    setJump(name ? { tab: next, name } : null);
    setShowSessions(false);
    setIntent(action);
    setVisit((n) => n + 1);
    setTab(next);
    setGlobalQuery("");
    setMenu(false);
    window.scrollTo(0, 0);
  }
  const q = globalQuery.trim().toLowerCase();
  const matches = !q
    ? []
    : [
        ...hosts
          .filter((h) =>
            [h.name, h.primary_mac, h.ip_address, ...(h.nics ?? []).map((n) => n.mac_address)].some(
              (v) => v?.toLowerCase().includes(q) || v?.toLowerCase().includes(q.replaceAll("-", ":")),
            ),
          )
          .slice(0, 6)
          .map((h) => ({ tab: "hosts" as const, name: h.name, detail: h.primary_mac })),
        ...images
          .filter((i) => i.name.toLowerCase().includes(q))
          .slice(0, 4)
          .map((i) => ({ tab: "images" as const, name: i.name, detail: tr("Image") })),
      ];
  const username = auth.user?.username || "";
  return (
    <div
      className="console"
      onKeyDown={(e) => {
        if (e.key === "Escape") setMenu(false);
      }}
    >
      {menu && <button className="shade" aria-label={tr("Close")} onClick={() => setMenu(false)} />}
      <aside className={menu ? "rail shown" : "rail"}>
        <button className="brand-link" onClick={() => navigate("dashboard")}>
          <Brand />
        </button>
        <nav aria-label={tr("Navigation")}>
          {nav.map(([id, label, Icon], index) => (
            <Fragment key={id}>
              {[0, 3, 6].includes(index) && (
                <h3>{tr(index === 0 ? "Workspace" : index === 3 ? "Operations" : "System")}</h3>
              )}
              <button
                title={tr(label)}
                aria-current={tab === id ? "page" : undefined}
                onClick={() => navigate(id)}
              >
                <Icon />
                {tr(label)}
                {id === "tasks" && activeCount > 0 && <b>{activeCount}</b>}
              </button>
            </Fragment>
          ))}
        </nav>
        <div className="rail-foot">
          <details className="health">
            <summary>
              <i className={wsConnected ? "up" : "warn"} />
              {tr(wsConnected ? "Server online" : "Reconnecting")}
              <ChevronUp size={15} />
            </summary>
            <small>
              {window.location.host} · {dashboard?.version || auth.version}
            </small>
            {dashboard?.services.map((s) => (
              <div key={s.name} title={tr(s.detail ?? "")}>
                <i className={s.active ? "up" : s.detail === "idle" ? "idle" : "warn"} />
                {s.name}
              </div>
            ))}
          </details>
          <div className="user">
            <span>{username.slice(0, 2).toUpperCase()}</span>
            <div>
              <strong>{username}</strong>
              <small>{tr(admin ? "Administrator" : "Viewer")}</small>
            </div>
            <button
              className="tool"
              title={tr("Sign out")}
              onClick={async () => {
                await api.authLogout();
                navigate("dashboard");
                await loadAuth();
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="top">
          <button
            className="tool mobile-menu"
            aria-label={tr("Open navigation")}
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <Menu />
          </button>
          <div
            className="lookup"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setGlobalQuery("");
            }}
          >
            <Search size={18} />
            <input
              ref={searchInputRef}
              type="search"
              value={globalQuery}
              onFocus={() => setMenu(false)}
              placeholder={tr(compact ? "Search…" : "Search computers, MAC or images")}
              aria-label={tr("Search computers, MAC or images")}
              onChange={(e) => setGlobalQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setGlobalQuery("");
                if (e.key === "Enter" && matches[0]) navigate(matches[0].tab, undefined, matches[0].name);
              }}
            />
            {!q && <kbd>Ctrl K</kbd>}
            {q && (
              <div className="popover">
                {matches.map((m) => (
                  <button key={m.tab + m.name + m.detail} onClick={() => navigate(m.tab, undefined, m.name)}>
                    {m.name}
                    <small>{m.detail}</small>
                  </button>
                ))}
                {!matches.length && <p>{tr("No results")}</p>}
              </div>
            )}
          </div>
          <div className="top-tools">
            <button
              className="tool refresh"
              title={tr("Refresh")}
              aria-busy={refreshing}
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await refreshAll();
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              <RefreshCw />
            </button>
            <Preferences {...preferences} />
            {admin && (
              <details
                className="quick"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.open = false;
                }}
              >
                <summary className="primary" aria-label={tr("New")}>
                  <Plus size={17} />
                  <span>{tr("New")}</span>
                  <ChevronDown size={14} />
                </summary>
                <div className="popover">
                  {actions.map(([id, action, label, Icon]) => (
                    <button
                      key={label}
                      onClick={(e) => {
                        e.currentTarget.closest("details")!.open = false;
                        navigate(id, action);
                      }}
                    >
                      <Icon size={16} />
                      {tr(label)}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        </header>
        <main key={tab}>
          {jump?.tab === tab && (
            <button className="reset-view" onClick={() => navigate(tab)}>
              {jump.name} · {tr("Show all")} <X size={14} />
            </button>
          )}
          {tab === "dashboard" && (
            <Dashboard
              data={dashboard}
              tasks={tasks}
              multicasts={multicasts}
              images={images}
              bandwidth={bandwidth}
              auditLogs={auditLogs}
              onNavigate={(target) => {
                if (target === "multicast") {
                  navigate("tasks");
                  setShowSessions(true);
                } else navigate(target);
              }}
              onAction={admin ? (a) => navigate("hosts", a) : undefined}
            />
          )}

          {tab === "hosts" && (
            <Hosts
              groups={jump ? [] : groups}
              manageGroups={admin && !jump}
              key={visit}
              intent={intent}
              interfaces={interfaces}
              allowPartialGroup={settings?.settings.mcast_group_start === "minimum"}
              dualBoot={settings?.settings.dual_boot}
              defaults={settings?.multicast_defaults ?? null}
              hosts={jump ? hosts.filter((h) => h.name === jump.name) : hosts}
              images={images}
              snapins={snapins}
              tasks={tasks}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === "images" && (
            <Images
              defaults={settings?.settings}
              admin={admin}
              key={visit}
              create={intent === "new"}
              images={jump ? images.filter((i) => i.name === jump.name) : images}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === "snapins" && <Snapins snapins={snapins} onRefresh={refreshAll} onNotify={notify} />}
          {tab === "tasks" && (
            <Tasks key={visit} admin={admin} initialSessions={showSessions} tasks={tasks} multicasts={multicasts} onRefresh={refreshAll} onNotify={notify} />
          )}
          {tab === "scheduler" && (
            <Scheduler
              admin={admin}
              schedules={schedules}
              hosts={hosts}
              images={images}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}
          {tab === "configuration" && (
            <Configuration
              tasks={tasks}
              admin={admin}
              username={username}
              version={dashboard?.version || auth.version}
              settings={settings}
              services={dashboard?.services ?? []}
              interfaces={interfaces}
              images={images}
              logs={auditLogs}
              onNotify={notify}
              onRefresh={refreshAll}
            />
          )}
          {tab === "audit" && <AuditLogs logs={auditLogs} />}
        </main>
      </div>
      {toast && (
        <button key={toast.msg} role="status" onClick={() => setToast(null)} className={"notice " + toast.kind}>
          {tr(toast.msg)} <X size={14} />
        </button>
      )}
    </div>
  );
}
export default App;
