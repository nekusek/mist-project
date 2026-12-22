import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { Activity, RefreshCw } from "lucide-react";
import { api } from "../api/client";
import type { BandwidthPoint, Diagnostics, MulticastSession, Task } from "../types";
import { transferSpeed, type SpeedUnit } from "../utils/tasks";
import { formatBytes, formatETA } from "../utils/format";
import { BandwidthChart } from "./BandwidthChart";

export function NetworkCheck() {
  const [snapshot, setSnapshot] = useState<Diagnostics | null>(null);
  const [error, setError] = useState("");
  const refresh = () => {
    setError("");
    api
      .diagnostics()
      .then(setSnapshot)
      .catch((e) => setError(String(e)));
  };
  useEffect(refresh, []);
  return (
    <details className="diagnostic p-4 text-xs">
      <summary className="font-semibold text-sm">{tr("Multicast diagnostics")}</summary>
      {error && <p role="alert">{error}</p>}
      {snapshot && (
        <div className="space-y-3 mt-4">
          <div className="flex items-center flex-wrap gap-3">
            <Activity size={15} />
            <strong>{snapshot.installed ? snapshot.sender : tr("udp-sender missing")}</strong>
            <span>
              {snapshot.origin} ·{" "}
              {snapshot.local_ip
                ? tr("Local address")
                : tr("Confirm this address resolves to the PXE server")}
            </span>
            <button className="ml-auto flex gap-2 items-center" onClick={refresh}>
              <RefreshCw size={14} />
              {tr("Refresh")}
            </button>
          </div>
          {snapshot.interfaces?.map((n) => (
            <div key={n.name} className="entry">
              <b>{n.name}</b>
              <span>{!n.up ? tr("Down") : n.carrier === "1" ? tr("Link up") : tr("Check carrier")}</span>
              <span>{n.speed > 0 ? n.speed + " Mbps" : tr("Speed unavailable")}</span>
              <span>{n.multicast ? tr("Multicast enabled") : tr("Multicast disabled")}</span>
              <small>
                {tr("TX drops")} {n.drops}
              </small>
            </div>
          ))}
          <p className="muted">
            {tr(
              "Local IPv4 group memberships. Check IGMP snooping, querier and multicast routing on the switch separately.",
            )}
          </p>
          <pre className="overflow-auto p-3 rounded bg-slate-100 dark:bg-slate-950">
            {snapshot.igmp || tr("No IGMP table available")}
          </pre>
        </div>
      )}
    </details>
  );
}
export function ReceiverStatus({ session: m, unit }: { session: MulticastSession; unit: SpeedUnit }) {
  const [rows, setRows] = useState<Task[]>([]);
  const [series, setSeries] = useState<BandwidthPoint[]>([]);
  const [error, setError] = useState("");
  const live = ["waiting", "running"].includes(m.status);
  useEffect(() => {
    let disposed = false;
    async function poll() {
      try {
        const data = await api.receivers(m.id);
        if (!disposed) {
          setRows(data ?? []);
          setError("");
        }
      } catch (e) {
        if (!disposed) setError(String(e));
      }
    }
    if (!live) return;
    void poll();
    const id = setInterval(poll, 2500);
    return () => {
      disposed = true;
      clearInterval(id);
    };
  }, [m.id, live]);
  useEffect(() => {
    if (!live) return;
    const ts = Math.floor(Date.now() / 1000);
    setSeries((prev) => [...prev.filter((p) => p.ts < ts && ts - p.ts < 60), { ts, bps: m.speed_bps }]);
  }, [m, live]);
  const eta = m.average_bps > 0 ? Math.ceil((m.bytes_total - m.bytes_sent) / m.average_bps) : 0;
  return (
    <div className="space-y-2 text-xs">
      <div className="flex gap-3 flex-wrap muted">
        <span>
          {formatBytes(m.bytes_sent)} / {formatBytes(m.bytes_total)}
        </span>
        <span>
          {tr("Avg")} {transferSpeed(m.average_bps, unit, document.documentElement.lang)}
        </span>
        {live && (
          <span>
            {tr("ETA")} {formatETA(eta)}
          </span>
        )}
        {m.retransmissions != null && (
          <span>
            {tr("Retransmissions")} {m.retransmissions}
          </span>
        )}
      </div>
      {live && <BandwidthChart unit={unit} points={series} currentBps={m.speed_bps} />}
      {error && <p role="alert">{error}</p>}
      <details
        open={live}
        onToggle={(e) => {
          if (!live && e.currentTarget.open)
            api
              .receivers(m.id)
              .then((r) => setRows(r ?? []))
              .catch((e) => setError(String(e)));
        }}
      >
        <summary>
          {tr("Clients")} {live && `· ${tr("{0} waiting", rows.filter((t) => t.status === "pending").length)}`}
        </summary>
        <div className="max-h-56 overflow-y-auto">
          {rows.map((t) => (
            <div key={t.id} className="entry">
              <strong>{t.host_name}</strong>
              {tr(t.status)} {t.ready_partition > 0 && ` · P${t.ready_partition}`}
              <small>
                {t.active_nic} {t.active_mac} {t.link_speed_mbps > 0 && t.link_speed_mbps + " Mbps"}
              </small>
              {t.error_message && <span className="text-rose-500">{t.error_message}</span>}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
