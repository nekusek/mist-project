import { Activity, Cpu, Disc, HardDrive, Monitor, Radio, Server } from "lucide-react";
import type { DashboardData, MulticastSession, Task } from "../types";
import { formatBytes, formatSpeed, statusColor } from "../utils/format";

interface Props {
  data: DashboardData | null;
  tasks: Task[];
  multicasts: MulticastSession[];
}

export function Dashboard({ data, tasks, multicasts }: Props) {
  const activeTasks = tasks.filter((t) => t.status === "pending" || t.status === "active");
  const activeMcasts = multicasts.filter((m) => m.status === "waiting" || m.status === "running");

  const stats = [
    { label: "Computer Labs", value: data?.counts.rooms ?? 0, icon: Server, color: "text-indigo-500" },
    { label: "Registered Hosts", value: data?.counts.hosts ?? 0, icon: Monitor, color: "text-sky-500" },
    { label: "Disk Images", value: data?.counts.images ?? 0, icon: Disc, color: "text-emerald-500" },
    { label: "Active Transfers", value: activeTasks.length + activeMcasts.length, icon: Activity, color: "text-amber-500" },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between"
          >
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{s.label}</p>
              <p className="text-2xl font-bold mt-1">{s.value}</p>
            </div>
            <div className={`p-3 rounded-xl bg-slate-100 dark:bg-slate-800 ${s.color}`}>
              <s.icon className="w-5 h-5" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Cpu className="w-4 h-4 text-indigo-500" />
            <h2 className="font-semibold text-sm">Host Services Status</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(data?.services ?? []).map((svc) => (
              <div
                key={svc.name}
                className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5"
              >
                <div>
                  <div className="text-sm font-medium uppercase tracking-wide">{svc.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{svc.detail}</div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full ${
                    svc.active
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : svc.name === "multicast"
                        ? "bg-slate-500/15 text-slate-500"
                        : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      svc.active ? "bg-emerald-500" : svc.name === "multicast" ? "bg-slate-400" : "bg-rose-500"
                    }`}
                  />
                  {svc.active ? "Online" : svc.name === "multicast" ? "Idle" : "Down"}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center gap-2 mb-4">
            <HardDrive className="w-4 h-4 text-emerald-500" />
            <h2 className="font-semibold text-sm">Images Storage</h2>
          </div>
          {data?.disk && data.disk.total_bytes > 0 ? (
            <div className="space-y-3">
              <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono">{data.disk.path}</span>
                <span>{data.disk.used_percent.toFixed(1)}% used</span>
              </div>
              <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${Math.min(data.disk.used_percent, 100)}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                <div>
                  <span className="text-slate-500 block">Used</span>
                  <span className="font-semibold">{formatBytes(data.disk.used_bytes)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Free</span>
                  <span className="font-semibold">{formatBytes(data.disk.free_bytes)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Total</span>
                  <span className="font-semibold">{formatBytes(data.disk.total_bytes)}</span>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Disk usage metrics are available on Linux servers.</p>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex items-center gap-2 mb-4">
          <Radio className="w-4 h-4 text-sky-500" />
          <h2 className="font-semibold text-sm">Live Sessions & Active Queue</h2>
        </div>

        {activeMcasts.length === 0 && activeTasks.length === 0 ? (
          <p className="text-sm text-slate-500">No active unicast or multicast transfers right now.</p>
        ) : (
          <div className="space-y-3">
            {activeMcasts.map((m) => (
              <div
                key={`mc-${m.id}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="font-medium">
                    Multicast #{m.id} — {m.room_name || "Ad-hoc"} ({m.image_name})
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span>Clients: {m.connected_clients}/{m.min_receivers}</span>
                    <span>Part {m.current_partition}/{m.total_partitions}</span>
                    <span>{formatSpeed(m.speed_bps)}</span>
                    <span className={`px-2 py-0.5 rounded-full border ${statusColor(m.status)}`}>{m.status}</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{ width: `${m.progress_percent}%` }}
                  />
                </div>
              </div>
            ))}

            {activeTasks.map((t) => (
              <div
                key={`task-${t.id}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="font-medium">
                    {t.host_name || t.host_mac} — <span className="uppercase text-xs">{t.type}</span> ({t.image_name})
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    {t.active_nic && <span className="font-mono">{t.active_nic}</span>}
                    <span>{formatSpeed(t.speed_bps)}</span>
                    <span>{t.progress_percent.toFixed(0)}%</span>
                    <span className={`px-2 py-0.5 rounded-full border ${statusColor(t.status)}`}>{t.status}</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 transition-all"
                    style={{ width: `${t.progress_percent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
