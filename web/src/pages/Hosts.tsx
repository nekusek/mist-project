import { useState } from "react";
import { Download, Network, Pencil, Plus, Power, Trash2, Upload } from "lucide-react";
import { api } from "../api/client";
import { Modal } from "../components/Modal";
import type { DiskImage, Host, Room } from "../types";
import { formatBytes } from "../utils/format";

interface Props {
  hosts: Host[];
  rooms: Room[];
  images: DiskImage[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function Hosts({ hosts, rooms, images, onRefresh, onNotify }: Props) {
  const [filterRoom, setFilterRoom] = useState<string>("");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Host | null>(null);

  const [name, setName] = useState("");
  const [primaryMAC, setPrimaryMAC] = useState("");
  const [roomID, setRoomID] = useState<string>("");
  const [imageID, setImageID] = useState<string>("");
  const [bootMode, setBootMode] = useState("uefi");

  const [taskModal, setTaskModal] = useState<{ host: Host; mode: "deploy" | "capture" } | null>(null);
  const [taskImageID, setTaskImageID] = useState("");
  const [taskWake, setTaskWake] = useState(true);

  const filtered = hosts.filter((h) => {
    if (filterRoom && String(h.room_id ?? "") !== filterRoom) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      h.name.toLowerCase().includes(q) ||
      h.primary_mac.toLowerCase().includes(q) ||
      (h.ip_address || "").toLowerCase().includes(q) ||
      (h.product_name || "").toLowerCase().includes(q)
    );
  });

  const openCreate = () => {
    setEditing(null);
    setName("");
    setPrimaryMAC("");
    setRoomID("");
    setImageID("");
    setBootMode("uefi");
    setModalOpen(true);
  };

  const openEdit = (h: Host) => {
    setEditing(h);
    setName(h.name);
    setPrimaryMAC(h.primary_mac);
    setRoomID(h.room_id ? String(h.room_id) : "");
    setImageID(h.image_id ? String(h.image_id) : "");
    setBootMode(h.boot_mode || "uefi");
    setModalOpen(true);
  };

  const saveHost = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Partial<Host> = {
      name,
      primary_mac: primaryMAC,
      room_id: roomID ? Number(roomID) : null,
      image_id: imageID ? Number(imageID) : null,
      boot_mode: bootMode,
      arch: "x86_64",
    };
    if (editing) {
      await api.updateHost(editing.id, payload);
      onNotify(`Host "${name}" updated`);
    } else {
      await api.createHost(payload);
      onNotify(`Host "${name}" added`);
    }
    setModalOpen(false);
    onRefresh();
  };

  const openTask = (host: Host, mode: "deploy" | "capture") => {
    const room = rooms.find((r) => r.id === host.room_id);
    const defaultImg = host.image_id ?? room?.default_image_id ?? images[0]?.id ?? 0;
    setTaskImageID(defaultImg ? String(defaultImg) : "");
    setTaskWake(true);
    setTaskModal({ host, mode });
  };

  const submitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskModal) return;
    if (taskModal.mode === "deploy") {
      await api.deployHost(taskModal.host.id, Number(taskImageID), taskWake);
      onNotify(`Deploy queued for ${taskModal.host.name}`);
    } else {
      await api.captureHost(taskModal.host.id, Number(taskImageID), taskWake);
      onNotify(`Capture queued for ${taskModal.host.name}`);
    }
    setTaskModal(null);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search host, MAC, IP..."
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm w-60"
          />
          <select
            value={filterRoom}
            onChange={(e) => setFilterRoom(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm"
          >
            <option value="">All Rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add Host
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Host</th>
              <th className="px-4 py-3">Room</th>
              <th className="px-4 py-3">NICs (Dual-NIC)</th>
              <th className="px-4 py-3">Hardware</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.map((h) => (
              <tr key={h.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3">
                  <div className="font-semibold">{h.name}</div>
                  <div className="text-xs font-mono text-slate-500">{h.primary_mac} • {h.ip_address || "no IP"}</div>
                </td>
                <td className="px-4 py-3 text-xs">
                  {h.room_name || <span className="text-slate-400">Unassigned</span>}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(h.nics && h.nics.length > 0 ? h.nics : [{ id: 0, host_id: h.id, mac_address: h.primary_mac, interface_name: "pxe", link_speed_mbps: 0, driver: "", is_primary: true, last_carrier: false }]).map((n) => (
                      <span
                        key={n.mac_address}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-xs font-mono"
                      >
                        <Network className={`w-3 h-3 ${n.last_carrier ? "text-emerald-500" : "text-slate-400"}`} />
                        {n.interface_name || "nic"} {n.link_speed_mbps > 0 ? `${n.link_speed_mbps >= 1000 ? `${n.link_speed_mbps / 1000}G` : `${n.link_speed_mbps}M`}` : ""}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                  <div>{h.product_name || "—"}</div>
                  <div>{h.disk_model ? `${h.disk_model} (${formatBytes(h.disk_size_bytes)})` : "—"}</div>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      title="Wake-on-LAN"
                      onClick={async () => {
                        await api.wakeHost(h.id);
                        onNotify(`WoL packet sent to ${h.name}`);
                      }}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-500 cursor-pointer"
                    >
                      <Power className="w-4 h-4" />
                    </button>
                    <button
                      title="Deploy Image (Unicast)"
                      disabled={images.length === 0}
                      onClick={() => openTask(h, "deploy")}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-indigo-500 disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      title="Capture Image"
                      disabled={images.length === 0}
                      onClick={() => openTask(h, "capture")}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-500 disabled:opacity-40 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => openEdit(h)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={async () => {
                        if (!confirm(`Delete host "${h.name}"?`)) return;
                        await api.deleteHost(h.id);
                        onNotify(`Host "${h.name}" deleted`);
                        onRefresh();
                      }}
                      className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No hosts found. PXE-boot a machine and select "Register" or add one manually.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Modal title={editing ? "Edit Host" : "Add Host"} open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={saveHost} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Hostname</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="lab101-pc01"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Primary MAC Address</label>
            <input
              required
              value={primaryMAC}
              onChange={(e) => setPrimaryMAC(e.target.value)}
              placeholder="aa:bb:cc:dd:ee:ff"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Room</label>
              <select
                value={roomID}
                onChange={(e) => setRoomID(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Boot Mode</label>
              <select
                value={bootMode}
                onChange={(e) => setBootMode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="uefi">UEFI (snponly.efi)</option>
                <option value="bios">Legacy BIOS (undionly.kpxe)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Assigned Image</label>
            <select
              value={imageID}
              onChange={(e) => setImageID(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">Inherit Room Default</option>
              {images.map((i) => (
                <option key={i.id} value={i.id}>{i.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">
              Save
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={taskModal?.mode === "deploy" ? `Unicast Deploy — ${taskModal.host.name}` : `Capture Image — ${taskModal?.host.name ?? ""}`}
        open={!!taskModal}
        onClose={() => setTaskModal(null)}
      >
        <form onSubmit={submitTask} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Target Image</label>
            <select
              required
              value={taskImageID}
              onChange={(e) => setTaskImageID(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {images.map((i) => (
                <option key={i.id} value={i.id}>{i.name}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={taskWake} onChange={(e) => setTaskWake(e.target.checked)} />
            Send Wake-on-LAN immediately
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTaskModal(null)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">
              Queue Task
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
