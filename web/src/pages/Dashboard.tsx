import { Activity, ArrowUpRight, CheckCircle2, Circle, Cpu, Disc, HardDrive, Monitor, Radio, Rocket, Server, ShieldAlert } from "lucide-react";
import { BandwidthChart } from "../components/BandwidthChart";
import type { AuditLog, BandwidthPoint, DashboardData, DiskImage, MulticastSession, Task } from "../types";
import { formatBytes, formatSpeed, statusColor } from "../utils/format";

interface Props {
  data: DashboardData | null;
  tasks: Task[];
  multicasts: MulticastSession[];
  images: DiskImage[];
  bandwidth: BandwidthPoint[];
  auditLogs: AuditLog[];
  onNavigate: (tab: string) => void;
}

export function Dashboard({ data, tasks, multicasts, images, bandwidth, auditLogs, onNavigate }: Props) {
  const activeTasks = tasks.filter((t) => t.status === "pending" || t.status === "active");
  const activeMcasts = multicasts.filter((m) => m.status === "waiting" || m.status === "running");
  const currentBps =
    activeTasks.reduce((acc, t) => acc + (t.speed_bps || 0), 0) +
    activeMcasts.reduce((acc, m) => acc + (m.speed_bps || 0), 0);

  const topImages = [...images]
    .filter((i) => i.compressed_bytes > 0)
    .sort((a, b) => b.compressed_bytes - a.compressed_bytes)
    .slice(0, 4);

  const hasCapturedImage = images.some((i) => i.compressed_bytes > 0);
  const showChecklist = (data?.counts.rooms ?? 0) === 0 || (data?.counts.hosts ?? 0) === 0 || !hasCapturedImage;

  const kpis = [
    {
      label: "Labs & Groups",
      value: data?.counts.rooms ?? 0,
      sub: "Managed classrooms",
      icon: Server,
      gradient: "from-indigo-500/15 to-indigo-500/5 border-indigo-500/20",
      iconColor: "text-indigo-500",
      tab: "rooms",
    },
    {
      label: "Workstations",
      value: data?.counts.hosts ?? 0,
      sub: "Registered MAC / Dual-NIC",
      icon: Monitor,
      gradient: "from-sky-500/15 to-sky-500/5 border-sky-500/20",
      iconColor: "text-sky-500",
      tab: "hosts",
    },
    {
      label: "Disk Images",
      value: data?.counts.images ?? 0,
      sub: formatBytes(images.reduce((s, i) => s + i.compressed_bytes, 0)) + " compressed",
      icon: Disc,
      gradient: "from-emerald-500/15 to-emerald-500/5 border-emerald-500/20",
      iconColor: "text-emerald-500",
      tab: "images",
    },
    {
      label: "Active Streams",
      value: activeTasks.length + activeMcasts.length,
      sub: currentBps > 0 ? formatSpeed(currentBps) : "Idle network",
      icon: Activity,
      gradient: "from-amber-500/15 to-amber-500/5 border-amber-500/20",
      iconColor: "text-amber-500",
      tab: "tasks",
    },
  ];

  const checklistSteps = [
    { done: (data?.counts.rooms ?? 0) > 0, label: "Create your first Computer Lab / Room", tab: "rooms" },
    { done: (data?.counts.images ?? 0) > 0, label: "Define a Disk Image target (Windows/Linux)", tab: "images" },
    { done: (data?.counts.hosts ?? 0) > 0, label: "PXE-boot a workstation & run Quick/Full Registration", tab: "hosts" },
    { done: hasCapturedImage, label: "Capture golden image or launch Multicast Deploy", tab: "rooms" },
  ];

  return (
    <div className="space-y-6">
      {showChecklist && (
        <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-r from-indigo-500/10 via-sky-500/5 to-transparent p-5">
          <div className="flex items-center gap-2 mb-3">
            <Rocket className="w-4 h-4 text-indigo-500" />
            <h2 className="font-semibold text-sm">Lab Readiness Checklist</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {checklistSteps.map((s) => (
              <button
                key={s.label}
                onClick={() => onNavigate(s.tab)}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 px-3 py-2.5 text-left text-xs hover:border-indigo-500/50 transition cursor-pointer"
              >
                {s.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className={s.done ? "line-through text-slate-400" : "font-medium"}>{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <button
            key={k.label}
            onClick={() => onNavigate(k.tab)}
            className={`text-left rounded-2xl border bg-gradient-to-br ${k.gradient} bg-white dark:bg-slate-900/90 p-5 transition hover:scale-[1.01] cursor-pointer`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {k.label}
              </span>
              <k.icon className={`w-5 h-5 ${k.iconColor}`} />
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-3xl font-bold tracking-tight tabular-nums">{k.value}</span>
              <ArrowUpRight className="w-4 h-4 text-slate-400" />
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{k.sub}</p>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-indigo-500" />
              <h2 className="font-semibold text-sm">Real-Time Imaging Throughput</h2>
            </div>
            <span className="text-xs text-slate-500">HTTP Stream + udpcast</span>
          </div>
          <BandwidthChart points={bandwidth} currentBps={currentBps} />
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <HardDrive className="w-4 h-4 text-emerald-500" />
              <h2 className="font-semibold text-sm">Storage Node Capacity</h2>
            </div>
            {data?.disk && data.disk.total_bytes > 0 ? (
              <div className="space-y-3">
                <div className="flex justify-between text-xs">
                  <span className="font-mono text-slate-500">{data.disk.path}</span>
                  <span className="font-semibold">{data.disk.used_percent.toFixed(1)}%</span>
                </div>
                <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      data.disk.used_percent > 85 ? "bg-rose-500" : "bg-emerald-500"
                    }`}
                    style={{ width: `${Math.min(data.disk.used_percent, 100)}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2">
                    <span className="text-slate-500 block">Used</span>
                    <span className="font-semibold">{formatBytes(data.disk.used_bytes)}</span>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2">
                    <span className="text-slate-500 block">Free</span>
                    <span className="font-semibold">{formatBytes(data.disk.free_bytes)}</span>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2">
                    <span className="text-slate-500 block">Total</span>
                    <span className="font-semibold">{formatBytes(data.disk.total_bytes)}</span>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Disk telemetry available on Linux host.</p>
            )}
          </div>

          {topImages.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Largest Images</div>
              {topImages.map((img) => (
                <div key={img.id} className="flex items-center justify-between text-xs">
                  <span className="truncate font-medium">{img.name}</span>
                  <span className="font-mono text-slate-500">{formatBytes(img.compressed_bytes)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center gap-2 mb-4">
            <Cpu className="w-4 h-4 text-sky-500" />
            <h2 className="font-semibold text-sm">Infrastructure Services</h2>
          </div>
          <div className="space-y-2.5">
            {(data?.services ?? []).map((svc) => (
              <div
                key={svc.name}
                className="flex items-center justify-between rounded-xl border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  {svc.active ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <ShieldAlert className={`w-4 h-4 shrink-0 ${svc.name === "multicast" ? "text-slate-400" : "text-rose-500"}`} />
                  )}
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider">{svc.name}</div>
                    <div className="text-[11px] text-slate-500">{svc.detail}</div>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                    svc.active
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : svc.name === "multicast"
                        ? "bg-slate-500/15 text-slate-500"
                        : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  {svc.active ? "Online" : svc.name === "multicast" ? "Standby" : "Offline"}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-sm">Active Tasks & Multicast</h2>
            <button onClick={() => onNavigate("tasks")} className="text-xs text-indigo-500 hover:underline cursor-pointer">
              Open Monitor
            </button>
          </div>
          {activeMcasts.length === 0 && activeTasks.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              All queues are idle. Ready for PXE / Multicast deployments.
            </div>
          ) : (
            <div className="space-y-3">
              {activeMcasts.map((m) => (
                <div key={`mc-${m.id}`} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">Multicast #{m.id} • {m.room_name || "Ad-hoc"}</span>
                    <span className={`px-2 py-0.5 rounded-full border ${statusColor(m.status)}`}>{m.status}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-sky-500 transition-all" style={{ width: `${m.progress_percent}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>Clients {m.connected_clients}/{m.min_receivers}</span>
                    <span>{formatSpeed(m.speed_bps)} • {m.progress_percent.toFixed(0)}%</span>
                  </div>
                </div>
              ))}
              {activeTasks.slice(0, 4).map((t) => (
                <div key={`t-${t.id}`} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold">{t.host_name || t.host_mac} ({t.type})</span>
                    <span className={`px-2 py-0.5 rounded-full border ${statusColor(t.status)}`}>{t.status}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full bg-indigo-500 transition-all" style={{ width: `${t.progress_percent}%` }} />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>{t.active_nic || "waiting PXE"}</span>
                    <span>{formatSpeed(t.speed_bps)} • {t.progress_percent.toFixed(0)}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-sm">Recent Activity</h2>
            <button onClick={() => onNavigate("audit")} className="text-xs text-indigo-500 hover:underline cursor-pointer">
              Full Log
            </button>
          </div>
          <div className="space-y-2.5">
            {auditLogs.slice(0, 6).map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800/70 pb-2 last:border-0">
                <div>
                  <span className="font-semibold">{a.username}</span>{" "}
                  <span className="font-mono text-indigo-500">{a.action}</span>{" "}
                  <span className="text-slate-500">{a.target}</span>
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">
                  {new Date(a.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <p className="text-xs text-slate-500 py-8 text-center">No recent audit events yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
