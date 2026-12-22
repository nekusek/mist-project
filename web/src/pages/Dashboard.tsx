import { TaskError } from "../components/TaskError";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  HardDrive,
  ListChecks,
  Monitor,
  Radio,
  Server,
} from "lucide-react";
import { BandwidthChart } from "../components/BandwidthChart";
import type { AuditLog, BandwidthPoint, DashboardData, DiskImage, MulticastSession, Task } from "../types";
import { savedSpeedUnit, transferSpeed } from "../utils/tasks";
import { formatBytes, statusColor } from "../utils/format";
import { tr } from "../i18n";

interface Props {
  data: DashboardData | null;
  tasks: Task[];
  multicasts: MulticastSession[];
  images: DiskImage[];
  bandwidth: BandwidthPoint[];
  auditLogs: AuditLog[];
  onNavigate: (tab: "hosts" | "tasks" | "images" | "audit" | "multicast") => void;
  onAction?: (action: "capture" | "deploy") => void;
}

export function Dashboard({
  data,
  tasks,
  multicasts,
  images,
  bandwidth,
  auditLogs,
  onNavigate,
  onAction,
}: Props) {
  if (!data) return <p className="blank">{tr("Reading server status…")}</p>;
  const speedUnit = savedSpeedUnit();
  const active = tasks.filter((t) => ["active", "pending"].includes(t.status));
  const sessions = multicasts.filter((m) => ["running", "waiting"].includes(m.status));
  const counters = [
    ["Computers", data.counts.hosts, Monitor, "hosts"],
    ["Disk images", images.length, HardDrive, "images"],
    ["Open tasks", active.length, ListChecks, "tasks"],
    ["Multicast sessions", sessions.length, Radio, "multicast"],
  ] as const;
  const { metrics: m, disk } = data;
  const used = disk.total_bytes ? Math.min(100, Math.round(disk.used_percent)) : null;
  const memory = m.ram_total ? (100 * m.ram_used) / m.ram_total : null;
  const recent = [...active, ...tasks.filter((t) => !active.includes(t))].slice(0, 5);
  return (
    <div className="overview">
      <div className="page-title">
        <h1>{tr("Overview")}</h1>
        {onAction && (
          <div>
            <button className="secondary" onClick={() => onAction("capture")}>
              <ArrowUpFromLine size={16} />
              {tr("Capture image")}
            </button>
            <button className="primary" onClick={() => onAction("deploy")}>
              <ArrowDownToLine size={16} />
              {tr("Deploy image")}
            </button>
          </div>
        )}
      </div>
      <div className="counters">
        {counters.map(([name, value, Icon, tab]) => (
          <button className="panel" key={name} onClick={() => onNavigate(tab)}>
            <span>
              <Icon size={22} strokeWidth={1.8} />
            </span>
            <div>
              {tr(name)}
              <strong key={value}>{value}</strong>
            </div>
          </button>
        ))}
      </div>
      <div className="dash-grid">
        <section className="panel traffic">
          <h2>
            {tr("Network traffic")}
            <small>{m.interface || tr("All interfaces")} · RX + TX</small>
          </h2>
          <BandwidthChart points={bandwidth} currentBps={bandwidth.at(-1)?.bps ?? 0} />
        </section>
        <section className="panel resources">
          <h2>
            {tr("Server resources")}
            <Server size={18} />
          </h2>
          {(
            [
              [
                "Image storage",
                used,
                formatBytes(disk.free_bytes) + " " + tr("free of") + " " + formatBytes(disk.total_bytes),
              ],
              ["Memory", memory, formatBytes(m.ram_used) + " / " + formatBytes(m.ram_total)],
              ["CPU", m.cpu, ""],
            ] as const
          ).map(([name, value, detail]) => (
            <div className="resource" key={name} title={name === "Image storage" ? disk.path : detail}>
              <div>
                {tr(name)}
                <small>{detail}</small>
                <b>{value === null ? "—" : Math.round(value) + "%"}</b>
              </div>
              <div className="meter">
                <div style={{ width: Math.max(0, Math.min(100, value ?? 0)) + "%" }} />
              </div>
            </div>
          ))}
        </section>
        <section className="panel recents">
          <h2>
            {tr("Recent tasks")}
            <button onClick={() => onNavigate("tasks")}>
              {tr("All tasks")}
              <ArrowRight size={14} />
            </button>
          </h2>
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  {["Computer", "Task", "Image", "Status"].map((x) => (
                    <th key={x}>{tr(x)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recent.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <b>{t.host_name}</b>
                    </td>
                    <td>{tr(t.type)}</td>
                    <td>{t.image_name}</td>
                    <td>
                      <span className={"badge " + statusColor(t.status)} data-status={t.status}>
                        {t.status === "active" && t.type !== "capture" ? Math.floor(t.progress_percent) + "%" : tr(t.status)}
                      </span>
                      {t.status === "active" && t.speed_bps > 0 && (
                        <small className="mt-1 block whitespace-nowrap text-slate-500 tabular-nums">
                          {transferSpeed(t.speed_bps, speedUnit, document.documentElement.lang)}
                        </small>
                      )}
                      <TaskError task={t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!recent.length && (
            <div className="blank">
              <ListChecks size={26} />
              {tr("The queue is empty.")}
              <button onClick={() => onNavigate("hosts")}>
                {tr("Manage computers")} <ArrowRight size={14} />
              </button>
            </div>
          )}
        </section>
        <section className="panel events">
          <h2>
            {tr("Recent activity")}
            <button onClick={() => onNavigate("audit")}>
              {tr("View log")} <ArrowRight size={14} />
            </button>
          </h2>
          {auditLogs.slice(0, 5).map((a) => (
            <div className="event-row" key={a.id}>
              <div>
                <b>{tr(a.action).replaceAll("_", " ")}</b>
                <small>
                  {a.username}
                  {a.target && a.target !== "auth" ? " · " + a.target : ""}
                </small>
              </div>
              <time title={new Date(a.created_at).toLocaleString(document.documentElement.lang)}>
                {new Date(a.created_at).toLocaleTimeString(document.documentElement.lang, {
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })}
              </time>
            </div>
          ))}
          {!auditLogs.length && <p className="blank">{tr("No events recorded yet.")}</p>}
        </section>
      </div>
    </div>
  );
}
