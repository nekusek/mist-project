import { Ban, Radio } from "lucide-react";
import { api } from "../api/client";
import type { MulticastSession, Task } from "../types";
import { formatETA, formatSpeed, statusColor } from "../utils/format";

interface Props {
  tasks: Task[];
  multicasts: MulticastSession[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function Tasks({ tasks, multicasts, onRefresh, onNotify }: Props) {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Radio className="w-4 h-4 text-sky-500" />
          <h2 className="text-lg font-semibold">Multicast Sessions (udp-sender)</h2>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {multicasts.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm">
                    Session #{m.id} — {m.room_name || "Custom Group"}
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
                        await api.cancelMulticast(m.id);
                        onNotify(`Cancelled multicast session #${m.id}`);
                        onRefresh();
                      }}
                      className="p-1 rounded hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                      title="Cancel session"
                    >
                      <Ban className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${m.progress_percent}%` }}
                />
              </div>

              <div className="flex flex-wrap justify-between text-xs text-slate-500">
                <span>Receivers: <strong>{m.connected_clients}</strong> / min {m.min_receivers}</span>
                <span>Partition: {m.current_partition} / {m.total_partitions}</span>
                <span>Speed: {formatSpeed(m.speed_bps)}</span>
                <span>{m.progress_percent.toFixed(1)}%</span>
              </div>
              {m.error_message && <p className="text-xs text-rose-500">{m.error_message}</p>}
            </div>
          ))}
          {multicasts.length === 0 && (
            <p className="text-sm text-slate-500">No multicast sessions have been run yet.</p>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Host Task Queue</h2>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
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
              {tasks.map((t) => (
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
                          await api.cancelTask(t.id);
                          onNotify(`Cancelled task #${t.id}`);
                          onRefresh();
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
              {tasks.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No tasks in queue.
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
