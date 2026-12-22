import { Ban } from "lucide-react";
import { NetworkCheck, ReceiverStatus } from "./MulticastStatus";
import { tr } from "../i18n";
import type { MulticastSession } from "../types";
import { statusColor } from "../utils/format";
import { transferSpeed, type SpeedUnit } from "../utils/tasks";

interface Props {
  sessions: MulticastSession[];
  unit: SpeedUnit;
  onCancel?: (session: MulticastSession) => void;
}

export function MulticastSessions({ sessions, unit, onCancel }: Props) {
  return (
    <div className="space-y-3">
      <NetworkCheck />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {sessions.map((m) => (
          <div
            key={m.id}
            className="panel p-5 space-y-3 [overflow-wrap:anywhere]"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-semibold text-sm">
                  {m.name || tr("Session")} #{m.id}
                </div>
                <div className="text-xs text-slate-500">
                  {" "}
                  {tr("Image:")} {m.image_name} • {m.mcast_addr}:{m.port} ({m.interface_name || "auto"}, TTL{" "}
                  {m.ttl})
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs px-2 py-0.5 rounded-full border ${statusColor(m.status)}`}>
                  {tr(m.status)}
                </span>
                {onCancel && (m.status === "waiting" || m.status === "running") && (
                  <button
                    onClick={() => onCancel(m)}
                    className="p-1 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                    title={tr("Cancel session")}
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="task-fill h-full bg-sky-500"
                data-running={m.status === "running"}
                style={{ width: `${m.progress_percent}%` }}
              />
            </div>

            <div className="flex flex-wrap justify-between text-xs text-slate-500">
              <span>
                {tr("Receivers:")} <strong>{m.connected_clients}</strong> / min {m.min_receivers}
              </span>
              <span>
                {tr("Partition:")} {m.current_partition} / {m.total_partitions}
              </span>
              <span>
                {tr("Speed:")} {transferSpeed(m.speed_bps, unit, document.documentElement.lang)}
              </span>
              <span>{m.progress_percent.toFixed(1)}%</span>
            </div>
            <ReceiverStatus session={m} unit={unit} />
            {m.error_message && <p className="text-xs text-rose-500">{m.error_message}</p>}
          </div>
        ))}
        {sessions.length === 0 && (
          <div className="lg:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
            {" "}
            {tr(
              "No multicast sessions yet. Select computers and start multicast from Computers.",
            )}{" "}
          </div>
        )}
      </div>
    </div>
  );
}
