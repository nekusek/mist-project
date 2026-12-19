import {NetworkCheck,ReceiverStatus} from "../components/MulticastStatus";
import { useState } from "react";
import { Ban, Radio, Trash2 } from "lucide-react";
import { api } from "../api/client";
import type { MulticastSession, NotifyFn, Task } from "../types";
import { formatETA, formatSpeed, statusColor } from "../utils/format";

interface Props {
  tasks: Task[];
  multicasts: MulticastSession[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Tasks({ tasks, multicasts, onRefresh, onNotify }: Props) {
  const [filter, setFilter] = useState<"all" | "active" | "completed" | "failed">("all");

  const filteredTasks = tasks.filter((t) => {
    if (filter === "active") return t.status === "pending" || t.status === "active";
    if (filter === "completed") return t.status === "completed";
    if (filter === "failed") return t.status === "failed" || t.status === "cancelled";
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-sky-500" />
          <h2 className="text-xl font-bold tracking-tight">Multicast sessions</h2>
        </div>
        <NetworkCheck/>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {multicasts.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm">
                    {m.name || "Session"} #{m.id} · {m.room_name || "Custom Group"}
                  </div>
                  <div className="text-xs text-slate-500">
                    Image: {m.image_name} • {m.mcast_addr}:{m.port} ({m.interface_name || "auto"}, TTL {m.ttl})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${statusColor(m.status)}`}>
                    {m.status}
                  </span>
                  {(m.status === "waiting" || m.status === "running") && (
                    <button
                      onClick={async () => {
                        try {
                          await api.cancelMulticast(m.id);
                          onNotify(`Cancelled multicast session #${m.id}`);
                          onRefresh();
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : "Cancel failed", "error");
                        }
                      }}
                      className="p-1 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                      title="Cancel session"
                    >
                      <Ban className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-sky-500 transition-all" style={{ width: `${m.progress_percent}%` }} />
              </div>

              <div className="flex flex-wrap justify-between text-xs text-slate-500">
                <span>Receivers: <strong>{m.connected_clients}</strong> / min {m.min_receivers}</span>
                <span>Partition: {m.current_partition} / {m.total_partitions}</span>
                <span>Speed: {formatSpeed(m.speed_bps)}</span>
                <span>{m.progress_percent.toFixed(1)}%</span>
              </div>
              <ReceiverStatus session={m}/>
              {m.error_message && <p className="text-xs text-rose-500">{m.error_message}</p>}
            </div>
          ))}
          {multicasts.length === 0 && (
            <div className="lg:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              No multicast sessions have been run yet. Launch one from Rooms & Labs.
            </div>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight">Host Task Queue</h2>
            <div className="flex gap-1 ml-2">
              {(["all", "active", "completed", "failed"] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setFilter(tab)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                    filter === tab
                      ? "bg-indigo-600 text-white"
                      : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={async () => {
              try {
                await api.clearCompletedTasks();
                onNotify("Cleared finished tasks");
                onRefresh();
              } catch (err) {
                onNotify(err instanceof Error ? err.message : "Failed to clear tasks", "error");
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear Finished
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Host</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Image</th>
                <th className="px-4 py-3">Active NIC</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Speed / ETA</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredTasks.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{t.host_name || `Host #${t.host_id}`}</div>
                    <div className="text-xs font-mono text-slate-500">{t.host_mac}</div>
                  </td>
                  <td className="px-4 py-3 text-xs uppercase font-mono">{t.type}</td>
                  <td className="px-4 py-3 text-xs">{t.image_name}</td>
                  <td className="px-4 py-3 text-xs font-mono">{t.active_nic || "—"}</td>
                  <td className="px-4 py-3 w-44">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-indigo-500 transition-all" style={{ width: `${t.progress_percent}%` }} />
                      </div>
                      <span className="text-xs w-10 text-right">{t.progress_percent.toFixed(0)}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {formatSpeed(t.speed_bps)} • {formatETA(t.eta_seconds)}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${statusColor(t.status)}`}>
                      {t.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {(t.status === "pending" || t.status === "active") && (
                      <button
                        onClick={async () => {
                          try {
                            await api.cancelTask(t.id);
                            onNotify(`Cancelled task #${t.id}`);
                            onRefresh();
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : "Cancel failed", "error");
                          }
                        }}
                        className="p-1.5 rounded hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                        title="Cancel task"
                      >
                        <Ban className="w-4 h-4" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {filteredTasks.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No tasks match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
