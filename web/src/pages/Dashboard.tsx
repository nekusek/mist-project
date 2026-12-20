import { Activity, ArrowRight, ChartNoAxesCombined, Clock3, Cpu, Disc3, HardDrive, ListChecks, Monitor, Radio, ScrollText } from "lucide-react";
import { BandwidthChart } from "../components/BandwidthChart";
import type { AuditLog, BandwidthPoint, DashboardData, DiskImage, MulticastSession, Task } from "../types";
import { formatBytes, statusColor } from "../utils/format";

interface Props {
  data: DashboardData | null;
  tasks: Task[];
  multicasts: MulticastSession[];
  images: DiskImage[];
  bandwidth: BandwidthPoint[];
  auditLogs: AuditLog[];
  onNavigate: (tab: "hosts"|"tasks"|"images"|"audit") => void;
}

export function Dashboard({ data, tasks, multicasts, images, bandwidth, auditLogs, onNavigate }: Props) {
  if(!data) return <p className="blank">Reading server status…</p>;
  const active = tasks.filter(t=>["active","pending"].includes(t.status));
  const sessions = multicasts.filter(m=>["running","waiting"].includes(m.status));
  const counters = [
    ["Registered hosts",data.counts.hosts,Monitor,"hosts","#2377b4"],
    ["Disk images",images.length,Disc3,"images","#8759b1"],
    ["Open tasks",active.length,ListChecks,"tasks","#3b8c47"],
    ["Multicast sessions",sessions.length,Radio,"tasks","#d48224"]
  ] as const;
  const {metrics:m,disk}=data;
  const used = disk.total_bytes ? Math.min(100, Math.round(disk.used_percent)) : null;
  const memory = m.ram_total ? 100*m.ram_used/m.ram_total : null;
  const recent = [...active,...tasks.filter(t=>!active.includes(t))].slice(0,6);
  return <div className="overview">
    <div className="page-title"><h1>Dashboard</h1><span><Activity size={14}/>{m.interface||"All interfaces"}</span></div>
    <div className="counters panel">
      {counters.map(([name,value,Icon,tab,color])=><button key={name} onClick={()=>onNavigate(tab)}>
        <Icon size={34} strokeWidth={1.7} color={color} fill={color+"16"}/>
        <strong>{value}</strong><span>{name}</span>
      </button>)}
    </div>
    <div className="dash-grid">
      <section className="panel traffic">
        <h2><ChartNoAxesCombined size={17}/>Bandwidth usage <small>Last 60 seconds · RX + TX</small></h2>
        <div className="inset"><BandwidthChart points={bandwidth} currentBps={bandwidth.at(-1)?.bps??0}/></div>
      </section>
      <section className="panel resources">
        <h2><HardDrive size={17}/>Server resources</h2>
        <div className="inset">
          <div className="usage">
            <div className="dial" style={{background:`conic-gradient(${(used??0)>90?"#ce6228":"#2779b7"} ${used??0}%,var(--track) 0)`}}>
              <span>{used===null?"—":used+"%"}<small>used</small></span>
            </div>
            <div><b>Image storage</b><p>{formatBytes(disk.free_bytes)} free of {formatBytes(disk.total_bytes)}</p><small>{disk.path}</small></div>
          </div>
          {([["CPU",m.cpu],["Memory",memory]] as const).map(([name,value])=>
            <div className="resource" key={name} title={name==="Memory"?formatBytes(m.ram_used)+" / "+formatBytes(m.ram_total):name}>
              <Cpu size={13}/>{name}<div className="meter"><div style={{width:Math.min(100,value??0)+"%"}}/></div>
              <b>{value===null?"—":Math.round(value)+"%"}</b>
            </div>)}
        </div>
      </section>
      <section className="panel">
        <h2><Clock3 size={16}/>Recent tasks <button onClick={()=>onNavigate("tasks")}>All tasks <ArrowRight size={13}/></button></h2>
        <div className="overflow-x-auto">
          <table><thead><tr><th>Host</th><th>Task</th><th>Image</th><th>Status</th></tr></thead>
          <tbody>{recent.map(t=><tr key={t.id}>
            <td><b>{t.host_name}</b></td><td className="capitalize">{t.type.replaceAll("_"," ")}</td><td>{t.image_name}</td>
            <td><span className={"badge "+statusColor(t.status)}>{t.status==="active"?Math.round(t.progress_percent)+"%":t.status}</span></td>
          </tr>)}</tbody></table>
        </div>
        {!recent.length&&<div className="blank"><ListChecks size={26}/>No tasks have been queued.<button onClick={()=>onNavigate("hosts")}>Manage hosts <ArrowRight size={14}/></button></div>}
      </section>
      <section className="panel">
        <h2><ScrollText size={16}/>Recent activity <button onClick={()=>onNavigate("audit")}>View log <ArrowRight size={13}/></button></h2>
        {auditLogs.slice(0,5).map(a=><div className="event-row" key={a.id}>
          <time title={new Date(a.created_at).toLocaleString()}>{new Date(a.created_at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",hour12:false})}</time>
          <span><b>{a.username}</b> {a.action.replaceAll("_"," ")} <small>{a.target}</small></span>
        </div>)}
        {!auditLogs.length&&<p className="blank">No events recorded yet.</p>}
      </section>
    </div>
  </div>;
}
