import { useEffect,useState } from "react";
import {Activity, ArrowUpRight, Boxes, Cpu, Disc3, HardDrive, MemoryStick, Monitor, Network, Radio, Server, Settings2, Workflow} from "lucide-react";
import { BandwidthChart } from "../components/BandwidthChart";
import { api } from "../api/client";
import type { AuditLog, BandwidthPoint, DashboardData, DiskImage, MulticastSession, Task } from "../types";
import { formatBytes, statusColor } from "../utils/format";

interface Props {
  admin: boolean;
  data: DashboardData | null;
  tasks: Task[];
  multicasts: MulticastSession[];
  images: DiskImage[];
  bandwidth: BandwidthPoint[];
  auditLogs: AuditLog[];
  onNavigate: (tab: string) => void;
}

export function Dashboard({admin,data,tasks,multicasts,images,bandwidth,auditLogs,onNavigate}: Props) {
 const [version,setVersion]=useState("");
 useEffect(()=>{
   if(!data?.version || data.version==="dev")return;
   api.checkUpdates().then(r=>setVersion(r.update_available?`Update ${r.latest_version}`:"Up to date")).catch(()=>setVersion("Check failed"));
 },[data?.version]);
 if(!data)return <div className="blank">Reading server status…</div>
 const active=tasks.filter(t=>["active","pending"].includes(t.status));
 const sessions=multicasts.filter(m=>["running","waiting"].includes(m.status));
 const kpis=[
  ["Workstations",data.counts.hosts,Monitor,"hosts"],
  ["Rooms",data.counts.rooms,Boxes,"rooms"],
  ["Images",images.length,Disc3,"images"],
  ["Open tasks",active.length,Workflow,"tasks"],
  ["Multicast",sessions.length,Radio,"tasks"],
 ] as const;
 const {metrics:m,disk}=data;
 const resources=[
  [Cpu,"CPU",m.cpu,""],
  [MemoryStick,"Memory",m.ram_total?100*m.ram_used/m.ram_total:null,`${formatBytes(m.ram_used)} / ${formatBytes(m.ram_total)}`],
  [HardDrive,"Image volume",disk.total_bytes?disk.used_percent:null,formatBytes(disk.free_bytes)+" free"]
 ] as const;
 return <div className="overview">
  <div className="flex items-center justify-between flex-wrap gap-3"><h1>Overview</h1>
   <div className="flex gap-2 text-xs items-center text-slate-500"><Server size={15}/> Mist {data.version} {version&&(admin?<button onClick={()=>onNavigate("settings")}>{version}</button>:<span>{version}</span>)}</div>
  </div>
  <div className="stats">
   {kpis.map(([name,value,Icon,tab])=><button key={name} onClick={()=>onNavigate(tab)}><Icon size={18}/><span>{name}</span><b>{value}</b><ArrowUpRight size={14}/></button>)}
  </div>
  <div className="board">
   <section><h2><Network/>Network traffic <small>{m.interface||"All interfaces"} · RX + TX</small></h2>
    <BandwidthChart points={bandwidth} currentBps={bandwidth.at(-1)?.bps??0}/>
   </section>
   <section><h2><Cpu/>Server resources</h2>
    {resources.map(([Icon,name,pct,detail])=><div key={name} className="my-4">
     <div className="flex items-center gap-2 mb-2"><Icon size={15}/>{name}<small className="ml-auto">{detail}</small><b>{pct==null?"—":Math.round(pct)+"%"}</b></div>
     <div className="meter"><div style={{width:Math.min(100,pct??0)+"%",background:(pct??0)>90?"#e88b27":undefined}}/></div>
    </div>)}
    <small className="font-mono break-all">{disk.path}</small>
   </section>
   <section><h2><Activity/>Recent tasks <button onClick={()=>onNavigate("tasks")}>View queue <ArrowUpRight size={14}/></button></h2>
    {tasks.slice(0,6).map(t=><div key={t.id} className="entry"><b>{t.host_name}</b><span>{t.type.replaceAll("_"," ")}</span><small>{t.image_name}</small><span className={`badge ${statusColor(t.status)}`}>{t.status}</span></div>)}
    {!tasks.length&&<div className="blank"><Workflow size={25}/>No tasks have been queued.<button onClick={()=>onNavigate("hosts")}>Manage workstations <ArrowUpRight size={14}/></button></div>}
   </section>
   <section><h2><Settings2/>Services</h2>
    {data.services.map(s=><div className="entry" key={s.name}><span className="capitalize">{s.name}</span><small>{s.detail}</small><i className={s.active?"online":s.name==="multicast"&&s.detail==="idle"?"idle":"warning"}/></div>)}
   </section>
   <section className="lg:col-span-2"><h2><Server/>Activity log <button onClick={()=>onNavigate("audit")}>View log <ArrowUpRight size={14}/></button></h2>
    {auditLogs.slice(0,5).map(a=><div className="entry" key={a.id}><time>{new Date(a.created_at).toLocaleString()}</time><b>{a.username}</b><span>{a.action.replaceAll("_"," ")}</span><small>{a.target}</small></div>)}
    {!auditLogs.length&&<p>No events recorded yet.</p>}
   </section>
  </div>
 </div>
}
