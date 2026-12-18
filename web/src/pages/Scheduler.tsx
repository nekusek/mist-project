import { useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { DiskImage, Host, NotifyFn, Room, ScheduledTask } from "../types";

interface Props {
  schedules: ScheduledTask[];
  rooms: Room[];
  hosts: Host[];
  images: DiskImage[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Scheduler({ schedules, rooms, hosts, images, onRefresh, onNotify }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmSched, setConfirmSched] = useState<ScheduledTask | null>(null);
  const [name, setName] = useState("");
  const [action, setAction] = useState<"wol" | "deploy" | "multicast_deploy">("multicast_deploy");
  const [targetType, setTargetType] = useState<"room" | "host">("room");
  const [targetID, setTargetID] = useState("");
  const [imageID, setImageID] = useState("");
  const [scheduleType, setScheduleType] = useState<"once" | "recurring">("recurring");
  const [runAt, setRunAt] = useState("");
  const [cronExpr, setCronExpr] = useState("0 22 * * 5");
  const [wakeHosts, setWakeHosts] = useState(true);

  const openModal = () => {
    setName("");
    setTargetID(rooms[0] ? String(rooms[0].id) : "");
    setImageID(images[0] ? String(images[0].id) : "");
    setModalOpen(true);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createSchedule({
        name,
        action,
        target_type: targetType,
        target_id: Number(targetID),
        image_id: action === "wol" ? null : imageID ? Number(imageID) : null,
        schedule_type: scheduleType,
        run_at: scheduleType === "once" && runAt ? new Date(runAt).toISOString() : null,
        cron_expr: scheduleType === "recurring" ? cronExpr : "",
        wake_hosts: wakeHosts,
      });
      onNotify(`Schedule "${name}" created`);
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create schedule", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Task & Power Scheduler</h2>
          <p className="text-xs text-slate-500">Automate recurring Wake-on-LAN, Unicast, or Friday-night lab Multicast re-imaging.</p>
        </div>
        <button
          onClick={openModal}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Schedule
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Target</th>
              <th className="px-4 py-3">Image</th>
              <th className="px-4 py-3">Schedule</th>
              <th className="px-4 py-3">Last Run</th>
              <th className="px-4 py-3">Enabled</th>
              <th className="px-4 py-3 text-right">Delete</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {schedules.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-medium flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-indigo-500" />
                  {s.name}
                </td>
                <td className="px-4 py-3 text-xs font-mono uppercase">{s.action}</td>
                <td className="px-4 py-3 text-xs">{s.target_type}: {s.target_name || s.target_id}</td>
                <td className="px-4 py-3 text-xs">{s.image_name || "—"}</td>
                <td className="px-4 py-3 text-xs font-mono">
                  {s.schedule_type === "recurring" ? s.cron_expr : s.run_at ? new Date(s.run_at).toLocaleString() : "—"}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">
                  {s.last_run_at ? new Date(s.last_run_at).toLocaleString() : "Never"}
                </td>
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={async (e) => {
                      await api.toggleSchedule(s.id, e.target.checked);
                      onRefresh();
                    }}
                  />
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => setConfirmSched(s)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
              </tr>
            ))}
            {schedules.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                  No scheduled tasks configured.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal title="Create Scheduled Task" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={create} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Task Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekly Lab 101 Reset" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Action</label>
              <select value={action} onChange={(e) => setAction(e.target.value as typeof action)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="multicast_deploy">Multicast Deploy</option>
                <option value="deploy">Unicast Deploy</option>
                <option value="wol">Wake-on-LAN Only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Target Type</label>
              <select
                value={targetType}
                onChange={(e) => {
                  const val = e.target.value as "room" | "host";
                  setTargetType(val);
                  setTargetID(val === "room" ? String(rooms[0]?.id ?? "") : String(hosts[0]?.id ?? ""));
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="room">Room / Lab</option>
                <option value="host">Single Host</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Target</label>
            <select required value={targetID} onChange={(e) => setTargetID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {targetType === "room"
                ? rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)
                : hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </div>
          {action !== "wol" && (
            <div>
              <label className="block text-xs font-medium mb-1">Image</label>
              <select value={imageID} onChange={(e) => setImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="">Use Room Default</option>
                {images.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Type</label>
              <select value={scheduleType} onChange={(e) => setScheduleType(e.target.value as "once" | "recurring")} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="recurring">Recurring (Cron)</option>
                <option value="once">One-Shot</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{scheduleType === "recurring" ? "Cron (min hr dom mon dow)" : "Run At"}</label>
              {scheduleType === "recurring" ? (
                <input value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} placeholder="0 22 * * 5" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
              ) : (
                <input type="datetime-local" value={runAt} onChange={(e) => setRunAt(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              )}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={wakeHosts} onChange={(e) => setWakeHosts(e.target.checked)} />
            Send Wake-on-LAN automatically
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Create</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmSched}
        title={`Delete ${confirmSched?.name ?? ""}`}
        message="Remove this scheduled automation?"
        onCancel={() => setConfirmSched(null)}
        onConfirm={async () => {
          if (!confirmSched) return;
          try {
            await api.deleteSchedule(confirmSched.id);
            onNotify(`Schedule "${confirmSched.name}" removed`);
            onRefresh();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Failed to delete schedule", "error");
          } finally {
            setConfirmSched(null);
          }
        }}
      />
    </div>
  );
}
