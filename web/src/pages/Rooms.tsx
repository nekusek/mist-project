import { useState } from "react";
import { Pencil, Plus, Power, Radio, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { Modal } from "../components/Modal";
import type { DiskImage, MulticastDefaults, NetInterfaceInfo, Room } from "../types";

interface Props {
  rooms: Room[];
  images: DiskImage[];
  interfaces: NetInterfaceInfo[];
  mcastDefaults: MulticastDefaults | null;
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function Rooms({ rooms, images, interfaces, mcastDefaults, onRefresh, onNotify }: Props) {
  const [editModal, setEditModal] = useState(false);
  const [editing, setEditing] = useState<Room | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [subnetCIDR, setSubnetCIDR] = useState("");
  const [broadcastIP, setBroadcastIP] = useState("255.255.255.255");
  const [defaultImageID, setDefaultImageID] = useState<string>("");

  const [mcastRoom, setMcastRoom] = useState<Room | null>(null);
  const [mcastImageID, setMcastImageID] = useState<string>("");
  const [mcastIface, setMcastIface] = useState("");
  const [mcastAddr, setMcastAddr] = useState("239.10.10.10");
  const [minReceivers, setMinReceivers] = useState(1);
  const [maxWaitSec, setMaxWaitSec] = useState(120);
  const [maxBitrate, setMaxBitrate] = useState("");
  const [ttl, setTTL] = useState(1);
  const [wakeHosts, setWakeHosts] = useState(true);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setSubnetCIDR("");
    setBroadcastIP("255.255.255.255");
    setDefaultImageID("");
    setEditModal(true);
  };

  const openEdit = (r: Room) => {
    setEditing(r);
    setName(r.name);
    setDescription(r.description);
    setSubnetCIDR(r.subnet_cidr);
    setBroadcastIP(r.broadcast_ip || "255.255.255.255");
    setDefaultImageID(r.default_image_id ? String(r.default_image_id) : "");
    setEditModal(true);
  };

  const saveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name,
      description,
      subnet_cidr: subnetCIDR,
      broadcast_ip: broadcastIP,
      default_image_id: defaultImageID ? Number(defaultImageID) : null,
    };
    if (editing) {
      await api.updateRoom(editing.id, payload);
      onNotify(`Room "${name}" updated`);
    } else {
      await api.createRoom(payload);
      onNotify(`Room "${name}" created`);
    }
    setEditModal(false);
    onRefresh();
  };

  const openMulticast = (r: Room) => {
    setMcastRoom(r);
    setMcastImageID(r.default_image_id ? String(r.default_image_id) : images[0] ? String(images[0].id) : "");
    setMcastIface(mcastDefaults?.interface || interfaces[0]?.name || "");
    setMinReceivers(Math.max(r.host_count ?? 1, mcastDefaults?.min_receivers ?? 1));
    setMaxWaitSec(mcastDefaults?.max_wait_sec ?? 120);
    setMaxBitrate(mcastDefaults?.max_bitrate ?? "");
    setTTL(mcastDefaults?.ttl ?? 1);
    setWakeHosts(true);
  };

  const launchMulticast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcastRoom) return;
    await api.startRoomMulticast(mcastRoom.id, {
      image_id: Number(mcastImageID),
      interface: mcastIface,
      mcast_addr: mcastAddr,
      min_receivers: Number(minReceivers),
      max_wait_sec: Number(maxWaitSec),
      max_bitrate: maxBitrate,
      ttl: Number(ttl),
      wake_hosts: wakeHosts,
    });
    onNotify(`Multicast session started for ${mcastRoom.name}`);
    setMcastRoom(null);
    onRefresh();
  };

  const handleWakeRoom = async (r: Room) => {
    const res = await api.wakeRoom(r.id);
    onNotify(`Sent Wake-on-LAN to ${res.woken_hosts}/${res.total_hosts} hosts in ${r.name}`);
  };

  const handleDelete = async (r: Room) => {
    if (!confirm(`Delete room "${r.name}"? Hosts will remain unassigned.`)) return;
    await api.deleteRoom(r.id);
    onNotify(`Room "${r.name}" deleted`);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Computer Labs / Rooms</h2>
          <p className="text-xs text-slate-500">Group hosts by lab, manage Wake-on-LAN, and start room-wide Multicast deploys.</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add Room
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {rooms.map((r) => {
          const defImg = images.find((i) => i.id === r.default_image_id);
          return (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-base">{r.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{r.description || "No description"}</p>
                  </div>
                  <span className="rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 px-2.5 py-0.5 text-xs font-medium">
                    {r.host_count ?? 0} hosts
                  </span>
                </div>

                <div className="mt-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                  <div>Subnet: <span className="font-mono">{r.subnet_cidr || "—"}</span></div>
                  <div>WoL Broadcast: <span className="font-mono">{r.broadcast_ip}</span></div>
                  <div>Default Image: <span className="font-medium text-slate-800 dark:text-slate-200">{defImg ? defImg.name : "None"}</span></div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  onClick={() => handleWakeRoom(r)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Power className="w-3.5 h-3.5 text-emerald-500" /> WoL All
                </button>
                <button
                  onClick={() => openMulticast(r)}
                  disabled={images.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5" /> Multicast Deploy
                </button>
                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={() => openEdit(r)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(r)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal title={editing ? "Edit Room" : "Create Room"} open={editModal} onClose={() => setEditModal(false)}>
        <form onSubmit={saveRoom} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Room Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Lab 101"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="24x MSI Z890 Workstations"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Subnet CIDR</label>
              <input
                value={subnetCIDR}
                onChange={(e) => setSubnetCIDR(e.target.value)}
                placeholder="10.10.101.0/24"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">WoL Broadcast IP</label>
              <input
                value={broadcastIP}
                onChange={(e) => setBroadcastIP(e.target.value)}
                placeholder="10.10.101.255"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Default Image</label>
            <select
              value={defaultImageID}
              onChange={(e) => setDefaultImageID(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">— None —</option>
              {images.map((img) => (
                <option key={img.id} value={img.id}>{img.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditModal(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">
              Save
            </button>
          </div>
        </form>
      </Modal>

      <Modal title={`Multicast Deploy — ${mcastRoom?.name ?? ""}`} open={!!mcastRoom} onClose={() => setMcastRoom(null)}>
        <form onSubmit={launchMulticast} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Image</label>
            <select
              required
              value={mcastImageID}
              onChange={(e) => setMcastImageID(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              {images.map((img) => (
                <option key={img.id} value={img.id}>{img.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Server Interface</label>
              <select
                value={mcastIface}
                onChange={(e) => setMcastIface(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              >
                <option value="">Auto</option>
                {interfaces.map((i) => (
                  <option key={i.name} value={i.name}>{i.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Multicast Address</label>
              <input
                value={mcastAddr}
                onChange={(e) => setMcastAddr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Min Receivers</label>
              <input
                type="number"
                min={1}
                value={minReceivers}
                onChange={(e) => setMinReceivers(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Max Wait (s)</label>
              <input
                type="number"
                min={10}
                value={maxWaitSec}
                onChange={(e) => setMaxWaitSec(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">TTL</label>
              <input
                type="number"
                min={1}
                max={64}
                value={ttl}
                onChange={(e) => setTTL(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Bitrate Limit (optional, e.g. 900m or 2g)</label>
            <input
              value={maxBitrate}
              onChange={(e) => setMaxBitrate(e.target.value)}
              placeholder="Unlimited"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
          <label className="flex items-center gap-2 text-sm pt-1">
            <input type="checkbox" checked={wakeHosts} onChange={(e) => setWakeHosts(e.target.checked)} />
            Automatically send Wake-on-LAN to all hosts in this room
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMcastRoom(null)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-sky-600 text-white font-medium cursor-pointer">
              Start Multicast Session
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
