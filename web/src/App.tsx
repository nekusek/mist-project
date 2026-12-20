import { useCallback, useEffect, useRef, useState } from "react";
import {
 CalendarClock, ChartColumn, ChevronRight, Disc3, Download, FileUp, Gauge, ListChecks, LogOut,
 Menu, Monitor, PlusCircle, Moon, Network, Package, Radio, RefreshCw, Search, Server,
 Settings as SettingsIcon, Sun, Upload, UserRound, X, Zap
} from "lucide-react";
import { Brand } from "./components/Brand";
import { api } from "./api/client";
import { useMistWS } from "./api/useMistWS";
import { AuthGate } from "./components/AuthGate";
import { AuditLogs } from "./pages/AuditLogs";
import { Dashboard } from "./pages/Dashboard";
import { Hosts, type HostAction } from "./pages/Hosts";
import { Images } from "./pages/Images";
import { PXEMenu } from "./pages/PXEMenu";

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
  ScheduledTask,
  Snapin,
  Task,
  WSEvent,
} from "./types";

type Tab = "dashboard" | "hosts" | "images" | "snapins" | "tasks" | "scheduler" | "pxe" | "audit" | "settings";

export function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [intent,setIntent]=useState<HostAction>();
  const [visit,setVisit]=useState(0);
  const [menu, setMenu] = useState(false);
  const [jump,setJump]=useState<{tab:Tab;name:string}|null>(null);
  const [globalQuery, setGlobalQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("mist_classic_theme");
    if (saved) return saved === "dark";
    return false;
  });

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);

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
      const [d, hs, im, tk, mc, sn, sc, au, bw, ifaces, st] = await Promise.all([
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
      ]);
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

  const admin = auth.user?.role==="admin";
  const nav = [
    ["dashboard","Dashboard",Gauge,"#146cac"],
    ["hosts","Hosts",Monitor,"#147ba1"],
    ["images","Images",Disc3,"#874ab0"],
    ["tasks","Tasks",ListChecks,"#268040"],
    ["scheduler","Scheduler",CalendarClock,"#ba5717"],
    ["snapins","Snapins",Package,"#9e6d20"],
    ["pxe","PXE Menu",Network,"#05788a"],
    ["audit","Reports",ChartColumn,"#4165b1"],
    ["settings","Settings",SettingsIcon,"#526478"],
  ] as const;
  const actions = [
    ["hosts","new","Add host",PlusCircle,"#358238"],
    ["images","new","Create image",Disc3,"#8253a6"],
    ["hosts","deploy","Deploy image",Download,"#1472b7"],
    ["hosts","capture","Capture image",Upload,"#bd6512"],
    ["hosts","multicast","Start multicast",Radio,"#157e79"],
    ["hosts","import","Import hosts",FileUp,"#456197"],
  ] as const;
  const activeCount=tasks.filter(t=>["pending","active"].includes(t.status)).length;
  function navigate(next:Tab, action?:HostAction, name?:string) {
    setJump(name ? {tab:next,name} : null);
    setIntent(action);
    setVisit(n=>n+1);
    setTab(next);
    setGlobalQuery("");
    setMenu(false);
    window.scrollTo(0,0);
  }
  const q = globalQuery.trim().toLowerCase();
  const matches = !q ? [] : [
    ...hosts.filter(h=>[h.name,h.primary_mac,h.ip_address,...(h.nics??[]).map(n=>n.mac_address)]
      .some(v=>v?.toLowerCase().includes(q) || v?.toLowerCase().includes(q.replaceAll("-",":"))))
      .slice(0,6).map(h=>({tab:"hosts" as const,name:h.name,detail:h.primary_mac})),
    ...images.filter(i=>i.name.toLowerCase().includes(q)).slice(0,4)
      .map(i=>({tab:"images" as const,name:i.name,detail:"Image"}))
  ];
  const title=nav.find(([id])=>id===tab)?.[1];
  return <div className="console">
    <header className="mast">
      <div className="layout mast-row">
        <button onClick={()=>navigate("dashboard")} aria-label="Mist dashboard"><Brand/></button>
        <span className="product">Network Imaging<br/>Management Console</span>
        <div className="user-tools">
          <span className="account"><UserRound size={15}/>{auth.user?.username}</span>
          <button title="Refresh all data" onClick={()=>void refreshAll()}><RefreshCw size={16}/></button>
          <button title="Toggle theme" onClick={()=>setDark(d=>!d)}>{dark?<Sun size={16}/>:<Moon size={16}/>}</button>
          <button title="Sign out" onClick={async()=>{await api.authLogout();navigate("dashboard");await loadAuth()}}><LogOut size={15}/><span>Log out</span></button>
        </div>
      </div>
    </header>
    <div className="tools">
      <div className="layout tools-row">
        <button className="mobile-menu" aria-label="Open navigation" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>} {title}</button>
        <nav className={menu?"modules shown":"modules"} aria-label="Management">
          {nav.filter(([id])=>id!=="settings"||admin).map(([id,label,Icon,color])=>
            <button key={id} title={label} aria-current={tab===id?"page":undefined} onClick={()=>navigate(id)}>
              <Icon size={28} color={color} fill={color+"22"} strokeWidth={1.85}/>
              {label}{id==="tasks"&&activeCount>0&&<b>{activeCount}</b>}
            </button>
          )}
        </nav>
        <div className="lookup" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setGlobalQuery("")}}>
          <Search size={16}/>
          <input ref={searchInputRef} type="search" value={globalQuery} onFocus={()=>setMenu(false)}
            placeholder="Find host, MAC or image" aria-label="Find host, MAC or image" onChange={e=>setGlobalQuery(e.target.value)}
            onKeyDown={e=>{if(e.key==="Escape")setGlobalQuery("");if(e.key==="Enter"&&matches[0])navigate(matches[0].tab,undefined,matches[0].name)}}/>
          {!q&&<kbd>Ctrl K</kbd>}
          {q&&<div className="matches">
            {matches.map(m=><button key={m.tab+m.name+m.detail} onClick={()=>navigate(m.tab,undefined,m.name)}>{m.name}<small>{m.detail}</small></button>)}
            {!matches.length&&<p>No hosts or images found.</p>}
          </div>}
        </div>
      </div>
    </div>
    <div className="layout workspace">
      <aside className="side">
        {admin&&<section className="panel quick">
          <h2><Zap size={16}/>Quick actions</h2>
          {actions.map(([id,action,label,Icon,color])=><button key={label} onClick={()=>navigate(id,action)}>
            <Icon size={16} color={color} strokeWidth={2.25}/>{label}<ChevronRight size={13}/>
          </button>)}
        </section>}
        <section className="panel server">
          <h2><Server size={16}/>Server status</h2>
          <div className="server-address"><i className={wsConnected?"up":"warn"}/><b>{window.location.host}</b></div>
          <p>{wsConnected?"Connected":"Reconnecting"} · Mist {dashboard?.version || auth.version}</p>
          {dashboard?.services.map(s=><div className="service" key={s.name} title={s.detail}>
            <span>{s.name}</span><small>{s.detail}</small>
            <i className={s.active?"up":s.detail==="idle"?"idle":"warn"}/>
          </div>)}
        </section>
      </aside>
      <main>
        {jump?.tab===tab && <button className="reset-view" onClick={()=>navigate(tab)}>Showing {jump.name} · Show all <X size={14}/></button>}
        {tab==="dashboard"&&<Dashboard data={dashboard} tasks={tasks} multicasts={multicasts} images={images} bandwidth={bandwidth} auditLogs={auditLogs} onNavigate={navigate}/>}
        {tab==="hosts"&&<Hosts key={visit} intent={intent} interfaces={interfaces} defaults={mcastDefaults} hosts={jump?hosts.filter(h=>h.name===jump.name):hosts} images={images} snapins={snapins} tasks={tasks} onRefresh={refreshAll} onNotify={notify}/>}
        {tab==="images"&&<Images key={visit} create={intent==="new"} images={jump?images.filter(i=>i.name===jump.name):images} onRefresh={refreshAll} onNotify={notify}/>}
        {tab==="snapins"&&<Snapins snapins={snapins} onRefresh={refreshAll} onNotify={notify}/>}
        {tab==="tasks"&&<Tasks tasks={tasks} multicasts={multicasts} onRefresh={refreshAll} onNotify={notify}/>}
        {tab==="scheduler"&&<Scheduler schedules={schedules} hosts={hosts} images={images} onRefresh={refreshAll} onNotify={notify}/>}
        {tab==="pxe"&&<PXEMenu onNotify={notify} images={images} multicasts={multicasts}/>}
        {tab==="audit"&&<AuditLogs logs={auditLogs}/>}
        {tab==="settings"&&admin&&<Settings interfaces={interfaces} onNotify={notify}/>}
      </main>
    </div>
    {toast&&<button role="status" onClick={()=>setToast(null)} className={"notice "+toast.kind}>{toast.msg} <X size={14}/></button>}
  </div>;
}
export default App;
