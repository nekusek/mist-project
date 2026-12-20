import { useState } from "react";
import { Ban, Download, FolderCheck, Pencil, Plus, Power, Radio, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { DiskImage, MulticastDefaults, NetInterfaceInfo, NotifyFn, Room } from "../types";

interface Props {
  rooms: Room[];
  images: DiskImage[];
  interfaces: NetInterfaceInfo[];
  mcastDefaults: MulticastDefaults | null;
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Rooms({ rooms, images, interfaces, mcastDefaults, onRefresh, onNotify }: Props) {
  const [editModal, setEditModal] = useState(false);
  const [editing, setEditing] = useState<Room | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [subnetCIDR, setSubnetCIDR] = useState("");
  const [broadcastIP, setBroadcastIP] = useState("255.255.255.255");
  const [defaultImageID, setDefaultImageID] = useState<string>("");

  const [sessionName,setSessionName]=useState("");const [port,setPort]=useState("");
  const [mcastRoom, setMcastRoom] = useState<Room | null>(null);
  const [mcastImageID, setMcastImageID] = useState<string>("");
  const [mcastIface, setMcastIface] = useState("");
  const [mcastAddr, setMcastAddr] = useState("239.10.10.10");
  const [minReceivers, setMinReceivers] = useState(1);
  const [maxWaitSec, setMaxWaitSec] = useState(120);
  const [maxBitrate, setMaxBitrate] = useState("");
  const [ttl, setTTL] = useState(1);
  const [wakeHosts, setWakeHosts] = useState(true);

  const [batchRoom, setBatchRoom] = useState<{ room: Room; mode: "unicast" | "assign" } | null>(null);
  const [batchImageID, setBatchImageID] = useState("");
  const [batchWake, setBatchWake] = useState(true);

  const [confirmRoom, setConfirmRoom] = useState<Room | null>(null);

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
    try {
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
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save room", "error");
    }
  };

  const openMulticast = (r: Room) => {
    setMcastRoom(r);setSessionName(r.name);setPort("");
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
    try {
      await api.startRoomMulticast(mcastRoom.id, {
        image_id: Number(mcastImageID), name:sessionName,port:Number(port),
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
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to start multicast", "error");
    }
  };

  const submitBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchRoom) return;
    try {
      if (batchRoom.mode === "unicast") {
        const res = await api.deployRoomAll(batchRoom.room.id, Number(batchImageID), batchWake);
        onNotify(`Queued Unicast deploy for ${res.queued}/${res.total} hosts in ${batchRoom.room.name}`);
      } else {
        await api.assignRoomImage(batchRoom.room.id, Number(batchImageID));
        onNotify(`Assigned default image to ${batchRoom.room.name} and all its hosts`);
      }
      setBatchRoom(null);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Batch operation failed", "error");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Rooms & Lab Groups</h2>
          <p className="text-xs text-slate-500">Group workstations by classroom for Multicast, batch Unicast, Wake-on-LAN, and image assignment.</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium shadow-xs cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Room / Group
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {rooms.map((r) => {
          const defImg = images.find((i) => i.id === r.default_image_id);
          return (
            <div
              key={r.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4 shadow-xs"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-base">{r.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{r.description || "No description"}</p>
                  </div>
                  <span className="rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 px-2.5 py-0.5 text-xs font-semibold">
                    {r.host_count ?? 0} hosts
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2.5">
                    <span className="text-slate-500 block text-[11px]">Subnet</span>
                    <span className="font-mono font-medium">{r.subnet_cidr || "—"}</span>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 p-2.5">
                    <span className="text-slate-500 block text-[11px]">WoL Broadcast</span>
                    <span className="font-mono font-medium">{r.broadcast_ip}</span>
                  </div>
                </div>

                <div className="mt-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 px-3 py-2 text-xs flex items-center justify-between">
                  <span className="text-slate-500">Default Image</span>
                  <span className="font-semibold truncate max-w-[180px]">{defImg ? defImg.name : "None"}</span>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={async () => {
                      try {
                        const res = await api.wakeRoom(r.id);
                        onNotify(`Sent Wake-on-LAN to ${res.woken_hosts}/${res.total_hosts} hosts in ${r.name}`);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : "WoL failed", "error");
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5 text-emerald-500" /> WoL All
                  </button>
                  <button
                    onClick={() => openMulticast(r)}
                    disabled={images.length === 0}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <Radio className="w-3.5 h-3.5" /> Multicast
                  </button>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    disabled={images.length === 0}
                    onClick={() => {
                      setBatchImageID(r.default_image_id ? String(r.default_image_id) : images[0] ? String(images[0].id) : "");
                      setBatchWake(true);
                      setBatchRoom({ room: r, mode: "unicast" });
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 py-1.5 font-medium disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-500" /> Unicast All
                  </button>
                  <button
                    disabled={images.length === 0}
                    onClick={() => {
                      setBatchImageID(r.default_image_id ? String(r.default_image_id) : images[0] ? String(images[0].id) : "");
                      setBatchRoom({ room: r, mode: "assign" });
                    }}
                    title="Assign image to all hosts in room"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FolderCheck className="w-3.5 h-3.5 text-amber-500" />
                  </button>
                  <button
                    onClick={async () => {
                      try {
                        await api.clearRoomTasks(r.id);
                        onNotify(`Cleared pending tasks in ${r.name}`);
                        onRefresh();
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : "Failed to clear tasks", "error");
                      }
                    }}
                    title="Cancel all pending tasks in room"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                  <button
                    onClick={() => openEdit(r)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setConfirmRoom(r)}
                    className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal title={editing ? "Edit Room / Group" : "Create Room / Group"} open={editModal} onClose={() => setEditModal(false)}>
        <form onSubmit={saveRoom} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Room Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Lab 101" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="24x MSI PRO Z890-P WIFI" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Subnet CIDR</label>
              <input value={subnetCIDR} onChange={(e) => setSubnetCIDR(e.target.value)} placeholder="10.10.101.0/24" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">WoL Broadcast IP</label>
              <input value={broadcastIP} onChange={(e) => setBroadcastIP(e.target.value)} placeholder="10.10.101.255" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Default Image</label>
            <select value={defaultImageID} onChange={(e) => setDefaultImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="">— None —</option>
              {images.map((img) => (
                <option key={img.id} value={img.id}>{img.name}{img.partition_number ? ` · partition ${img.partition_number}` : ""}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditModal(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Save</button>
          </div>
        </form>
      </Modal>

      <Modal title={`Multicast Deploy — ${mcastRoom?.name ?? ""}`} open={!!mcastRoom} onClose={() => setMcastRoom(null)}>
        <form onSubmit={launchMulticast} className="space-y-3">
          <div className="grid grid-cols-2 gap-3 text-xs"><label>Session name<input className="field" maxLength={100} required value={sessionName} onChange={e=>setSessionName(e.target.value)}/></label>
          <label>UDP base port<input type="number" min={1024} step={2} placeholder="Automatic" className="field" value={port} onChange={e=>setPort(e.target.value)}/></label></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" required />Overwrite the selected disk or partition on each participating workstation</label>
          <div>
            <label className="block text-xs font-medium mb-1">Image</label>
            <select required value={mcastImageID} onChange={(e) => setMcastImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {images.map((img) => (
                <option key={img.id} value={img.id}>{img.name}{img.partition_number ? ` · partition ${img.partition_number}` : ""}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Server Interface</label>
              <select value={mcastIface} onChange={(e) => setMcastIface(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono">
                <option value="">Auto</option>
                {interfaces.map((i) => (
                  <option key={i.name} value={i.name}>{i.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Multicast Address</label>
              <input value={mcastAddr} onChange={(e) => setMcastAddr(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Min Receivers</label>
              <input type="number" min={1} value={minReceivers} onChange={(e) => setMinReceivers(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Max Wait (s)</label>
              <input type="number" min={10} value={maxWaitSec} onChange={(e) => setMaxWaitSec(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">TTL</label>
              <input type="number" min={1} max={64} value={ttl} onChange={(e) => setTTL(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Bitrate Limit (optional, e.g. 900m or 2g)</label>
            <input value={maxBitrate} onChange={(e) => setMaxBitrate(e.target.value)} placeholder="Unlimited" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
          </div>
          <label className="flex items-center gap-2 text-sm pt-1">
            <input type="checkbox" checked={wakeHosts} onChange={(e) => setWakeHosts(e.target.checked)} />
            Automatically send Wake-on-LAN to all hosts in this room
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMcastRoom(null)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-sky-600 text-white font-medium cursor-pointer">Start Multicast</button>
          </div>
        </form>
      </Modal>

      <Modal
        title={batchRoom?.mode === "unicast" ? `Batch Unicast Deploy — ${batchRoom.room.name}` : `Assign Default Image — ${batchRoom?.room.name ?? ""}`}
        open={!!batchRoom}
        onClose={() => setBatchRoom(null)}
      >
        <form onSubmit={submitBatch} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Select Image</label>
            <select required value={batchImageID} onChange={(e) => setBatchImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {images.map((i) => (
                <option key={i.id} value={i.id}>{i.name}{i.partition_number ? ` · partition ${i.partition_number}` : ""}</option>
              ))}
            </select>
          </div>
          {batchRoom?.mode === "unicast" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" required />Overwrite the selected disk or partition on each enabled workstation</label>}
          {batchRoom?.mode === "unicast" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={batchWake} onChange={(e) => setBatchWake(e.target.checked)} />
              Send Wake-on-LAN to all enabled hosts
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBatchRoom(null)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Apply</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmRoom}
        title={`Delete ${confirmRoom?.name ?? ""}`}
        message="Delete this room? Registered hosts inside it will remain in inventory as unassigned."
        onCancel={() => setConfirmRoom(null)}
        onConfirm={async () => {
          if (!confirmRoom) return;
          try {
            await api.deleteRoom(confirmRoom.id);
            onNotify(`Room "${confirmRoom.name}" deleted`);
            onRefresh();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Failed to delete room", "error");
          } finally {
            setConfirmRoom(null);
          }
        }}
      />
    </div>
  );
}
