import { useEffect, useState } from "react";
import { Download, FileDown, FileUp, FolderInput, Network, Pencil, Plus, Power, ShieldCheck, Terminal, Trash2, Upload, X } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { NetInterfaceInfo, MulticastDefaults, DiskImage, Host, NotifyFn, Room, Snapin, Task } from "../types";
import { formatBytes, statusColor } from "../utils/format";

interface Props {
  interfaces:NetInterfaceInfo[];defaults:MulticastDefaults|null;
  hosts: Host[];
  rooms: Room[];
  images: DiskImage[];
  snapins: Snapin[];
  tasks: Task[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Hosts({ interfaces,defaults,hosts, rooms, images, snapins, tasks, onRefresh, onNotify }: Props) {
  const [multi,setMulti]=useState(false);
  const [sort,setSort]=useState("name");
  const [page,setPage]=useState(0);
  const [filterRoom, setFilterRoom] = useState<string>("");
  const [search, setSearch] = useState("");
  const [selectedIDs, setSelectedIDs] = useState<number[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Host | null>(null);
  const [inspecting, setInspecting] = useState<Host | null>(null);
  const [inspectTab, setInspectTab] = useState<"hw" | "nics" | "snapins" | "domain">("hw");
  const [hostSnapinIDs, setHostSnapinIDs] = useState<number[]>([]);

  const [name, setName] = useState("");
  const [primaryMAC, setPrimaryMAC] = useState("");
  const [roomID, setRoomID] = useState<string>("");
  const [imageID, setImageID] = useState<string>("");
  const [bootMode, setBootMode] = useState("uefi");
  const [assetTag, setAssetTag] = useState("");
  const [notes, setNotes] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [adJoin, setADJoin] = useState(false);
  const [adDomain, setADDomain] = useState("");
  const [adOU, setADOU] = useState("");
  const [hostnameChanger, setHostnameChanger] = useState(true);

  const [taskModal, setTaskModal] = useState<{ host: Host; mode: "deploy" | "capture" } | null>(null);
  const [taskImageID, setTaskImageID] = useState("");
  const [taskWake, setTaskWake] = useState(true);

  const [batchModal, setBatchModal] = useState<"deploy" | "move_room" | null>(null);
  const [batchImageID, setBatchImageID] = useState("");
  const [batchRoomID, setBatchRoomID] = useState("");
  const [batchWake, setBatchWake] = useState(true);

  const [csvModal, setCsvModal] = useState(false);
  const [csvText, setCsvText] = useState("name,mac,room\n");
  const [csvRoomID, setCsvRoomID] = useState("");

  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (!inspecting) return;
    api.getHostSnapins(inspecting.id).then((res) => setHostSnapinIDs(res.snapin_ids ?? [])).catch(() => setHostSnapinIDs([]));
  }, [inspecting]);

  const filtered = hosts.filter((h) => {
    if (filterRoom && String(h.room_id ?? "") !== filterRoom) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      h.name.toLowerCase().includes(q) ||
      h.primary_mac.toLowerCase().includes(q) || h.nics?.some(n=>n.mac_address.includes(q.replaceAll("-",":"))) ||
      (h.ip_address || "").toLowerCase().includes(q) ||
      (h.asset_tag || "").toLowerCase().includes(q) ||
      (h.product_name || "").toLowerCase().includes(q)
    );
  });

  filtered.sort((a,b)=>sort==="seen"?(b.last_seen_at??"").localeCompare(a.last_seen_at??""):sort==="room"?(a.room_name??"").localeCompare(b.room_name??""):a.name.localeCompare(b.name,undefined,{numeric:true}));
  const pages=Math.max(1,Math.ceil(filtered.length/25));
  const index=Math.min(page,pages-1);
  useEffect(()=>{setPage(0);setSelectedIDs([])},[search,filterRoom]);
  const allSelected = filtered.length > 0 && filtered.every((h) => selectedIDs.includes(h.id));
  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIDs([]);
    } else {
      setSelectedIDs(filtered.map((h) => h.id));
    }
  };
  const toggleSelectOne = (id: number) => {
    setSelectedIDs((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setPrimaryMAC("");
    setRoomID("");
    setImageID("");
    setBootMode("uefi");
    setAssetTag("");
    setNotes("");
    setEnabled(true);
    setADJoin(false);
    setADDomain("");
    setADOU("");
    setHostnameChanger(true);
    setModalOpen(true);
  };

  const openEdit = (h: Host) => {
    setEditing(h);
    setName(h.name);
    setPrimaryMAC(h.primary_mac);
    setRoomID(h.room_id ? String(h.room_id) : "");
    setImageID(h.image_id ? String(h.image_id) : "");
    setBootMode(h.boot_mode || "uefi");
    setAssetTag(h.asset_tag || "");
    setNotes(h.notes || "");
    setEnabled(h.enabled ?? true);
    setADJoin(h.ad_join ?? false);
    setADDomain(h.ad_domain || "");
    setADOU(h.ad_ou || "");
    setHostnameChanger(h.hostname_changer ?? true);
    setModalOpen(true);
  };

  const saveHost = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Partial<Host> = {
        name,
        primary_mac: primaryMAC,
        room_id: roomID ? Number(roomID) : null,
        image_id: imageID ? Number(imageID) : null,
        boot_mode: bootMode,
        arch: "x86_64",
        asset_tag: assetTag,
        notes,
        enabled,
        ad_join: adJoin,
        ad_domain: adDomain,
        ad_ou: adOU,
        hostname_changer: hostnameChanger,
      };
      if (editing) {
        const upd = await api.updateHost(editing.id, payload);
        if (inspecting?.id === upd.id) setInspecting(upd);
        onNotify(`Host "${name}" updated`);
      } else {
        await api.createHost(payload);
        onNotify(`Host "${name}" added`);
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save host", "error");
    }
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
    try {
      if (taskModal.mode === "deploy") {
        await api.deployHost(taskModal.host.id, Number(taskImageID), taskWake);
        onNotify(`Deploy queued for ${taskModal.host.name}`);
      } else {
        await api.captureHost(taskModal.host.id, Number(taskImageID), taskWake);
        onNotify(`Capture queued for ${taskModal.host.name}`);
      }
      setTaskModal(null);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to queue task", "error");
    }
  };

  const importCSV = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.importHostsCSV(csvText, csvRoomID ? Number(csvRoomID) : null);
      onNotify(`Imported ${res.imported} hosts`);
      setCsvModal(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "CSV import failed", "error");
    }
  };

  const hostTasks = inspecting ? tasks.filter((t) => t.host_id === inspecting.id).slice(0, 6) : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-xl font-semibold">Workstations · {filtered.length}</h1>
      <select aria-label="Sort workstations" value={sort} onChange={e=>setSort(e.target.value)} className="text-xs bg-transparent"><option value="name">Name</option><option value="room">Room</option><option value="seen">Recently seen</option></select></div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search host, MAC, IP, asset tag..."
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm w-64"
          />
          <select
            value={filterRoom}
            onChange={(e) => setFilterRoom(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
          >
            <option value="">All Rooms</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/v1/hosts/export"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium"
          >
            <FileDown className="w-4 h-4" /> Export CSV
          </a>
          <button
            onClick={() => setCsvModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium cursor-pointer"
          >
            <FileUp className="w-4 h-4" /> Import CSV
          </button>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add Host
          </button>
        </div>
      </div>

      {selectedIDs.length > 0 && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-indigo-700 dark:text-indigo-300">
            {selectedIDs.length} workstation(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={async () => {
                try {
                  const res = await api.batchHosts({ action: "wol", host_ids: selectedIDs });
                  onNotify(`Sent Wake-on-LAN to ${res.affected} hosts`);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : "Batch WoL failed", "error");
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-3 py-1.5 font-medium cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" /> Wake Selected
            </button>
            <button
              disabled={images.length === 0}
              onClick={() => {
                setBatchImageID(images[0] ? String(images[0].id) : "");
                setBatchWake(true);
                setBatchModal("deploy");
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 text-white px-3 py-1.5 font-medium disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Deploy Selected
            </button>
            <button className="px-3 py-1.5 bg-teal-700 text-white rounded-lg" onClick={()=>setMulti(true)}>Multicast</button>
            <button
              onClick={() => {
                setBatchRoomID(rooms[0] ? String(rooms[0].id) : "");
                setBatchModal("move_room");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-medium cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" /> Move to Room
            </button>
            <button
              onClick={() =>
                setConfirmState({
                  title: "Delete Selected Hosts",
                  message: `Permanently delete ${selectedIDs.length} selected workstation(s)?`,
                  onConfirm: async () => {
                    const res = await api.batchHosts({ action: "delete", host_ids: selectedIDs });
                    setSelectedIDs([]);
                    onNotify(`Deleted ${res.affected} hosts`);
                    onRefresh();
                  },
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white px-3 py-1.5 font-medium cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 w-8">
                <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
              </th>
              <th className="px-4 py-3">Workstation</th>
              <th className="px-4 py-3">Lab / Room</th>
              <th className="px-4 py-3">NICs (Dual-NIC)</th>
              <th className="px-4 py-3">Hardware & Disk</th>
              <th className="px-4 py-3">AD / Tag</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.slice(index*25,index*25+25).map((h) => (
              <tr
                key={h.id}
                onClick={() => { setInspecting(h); setInspectTab("hw"); }}
                className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
              >
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selectedIDs.includes(h.id)} onChange={() => toggleSelectOne(h.id)} />
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${h.enabled ? "bg-emerald-500" : "bg-slate-400"}`} />
                    {h.name}
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {h.boot_mode}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-500 mt-0.5">{h.primary_mac} • {h.ip_address || "no IP"}</div>
                </td>
                <td className="px-4 py-3 text-xs">
                  {h.room_name || <span className="text-slate-400">Unassigned</span>}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {(h.nics && h.nics.length > 0 ? h.nics : [{ id: 0, host_id: h.id, mac_address: h.primary_mac, interface_name: "pxe", link_speed_mbps: 0, driver: "", is_primary: true, last_carrier: false }]).map((n) => (
                      <span
                        key={n.mac_address}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-mono"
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
                <td className="px-4 py-3 text-xs">
                  {h.asset_tag && <span className="font-mono text-slate-500 mr-2">#{h.asset_tag}</span>}
                  {h.ad_join && (
                    <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-500">
                      <ShieldCheck className="w-3 h-3" /> AD
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="inline-flex items-center gap-1">
                    <button
                      title="Wake-on-LAN"
                      onClick={async () => {
                        try {
                          await api.wakeHost(h.id);
                          onNotify(`WoL sent to ${h.name}`);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : "WoL failed", "error");
                        }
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
                      onClick={() =>
                        setConfirmState({
                          title: `Delete ${h.name}`,
                          message: `Remove workstation "${h.name}" (${h.primary_mac}) from inventory?`,
                          onConfirm: async () => {
                            await api.deleteHost(h.id);
                            if (inspecting?.id === h.id) setInspecting(null);
                            onNotify(`Host "${h.name}" deleted`);
                            onRefresh();
                          },
                        })
                      }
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
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  No hosts found. PXE-boot a machine and choose Quick/Full Registration, or import a CSV.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages>1&&<div className="flex gap-4 justify-end"><button className="disabled:opacity-40" disabled={!index} onClick={()=>setPage(index-1)}>Previous</button>{index+1} / {pages}<button className="disabled:opacity-40" disabled={index>=pages-1} onClick={()=>setPage(index+1)}>Next</button></div>}
      <Modal title="Multicast deployment" open={multi} onClose={()=>setMulti(false)}>
       <form className="grid gap-3 text-xs" onSubmit={async e=>{
        e.preventDefault();
        const fields=Object.fromEntries(new FormData(e.currentTarget));
        try{
         await api.startMulticast({...fields,host_ids:selectedIDs,wake_hosts:!!fields.wake_hosts,image_id:Number(fields.image_id),port:Number(fields.port),min_receivers:Number(fields.min_receivers),max_wait_sec:Number(fields.max_wait_sec),ttl:Number(fields.ttl)});
         setMulti(false);setSelectedIDs([]);onRefresh();onNotify("Multicast session created")
        }catch(e){onNotify(String(e),"error")}
       }}>
        <label>Session name<input className="field" name="name" required maxLength={100}/></label>
        <label>Image<select name="image_id" required className="field"><option value="">Select a captured image</option>{images.filter(i=>i.captured_at&&i.is_enabled).map(i=><option key={i.id} value={i.id}>{i.name}{i.partition_number ? ` · partition ${i.partition_number}` : ""}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-3">
          <label>Interface<select name="interface" className="field" defaultValue={defaults?.interface}><option value="">Auto</option>{interfaces.map(n=><option key={n.name}>{n.name}</option>)}</select></label>
          <label>Multicast group<input className="field" name="mcast_addr" defaultValue="239.10.10.10"/></label>
          <label>Base port<input className="field" type="number" step={2} min={1024} name="port" placeholder="Auto"/></label>
          <label>Minimum clients<input className="field" type="number" min={1} required name="min_receivers" defaultValue={selectedIDs.length} max={selectedIDs.length}/></label>
          <label>Wait (seconds)<input className="field" type="number" min={10} max={3600} name="max_wait_sec" defaultValue={defaults?.max_wait_sec??120}/></label>
          <label>TTL<input className="field" type="number" min={1} max={255} name="ttl" defaultValue={defaults?.ttl??1}/></label>
        </div>
        <label>Bitrate limit<input className="field" name="max_bitrate" placeholder="Unlimited" defaultValue={defaults?.max_bitrate}/></label>
        <label><input type="checkbox" name="wake_hosts" defaultChecked/> Send Wake-on-LAN</label>
        <div className="max-h-24 overflow-auto">{hosts.filter(h=>selectedIDs.includes(h.id)).map(h=>h.name).join(", ")}</div>
        <label><input type="checkbox" required/> Overwrite the disk or partition on {selectedIDs.length} selected workstations</label>
        <button className="bg-indigo-600 text-white rounded-lg py-2">Start multicast</button>
       </form>
      </Modal>
      {inspecting && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-xs" onClick={() => setInspecting(null)}>
          <div
            className="w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold">{inspecting.name}</h3>
                <p className="text-xs font-mono text-slate-500">{inspecting.primary_mac} • {inspecting.room_name || "Unassigned"}</p>
              </div>
              <button onClick={() => setInspecting(null)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-medium">
              {(["hw", "nics", "snapins", "domain"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setInspectTab(t)}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                    inspectTab === t ? "bg-indigo-600 text-white" : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {t === "hw" ? "Hardware" : t === "nics" ? "Dual-NIC" : t === "snapins" ? "Snapins" : "Policy & Tasks"}
                </button>
              ))}
            </div>

            {inspectTab === "hw" && (
              <div className="space-y-3 text-xs">
                {[
                  ["Manufacturer", inspecting.manufacturer || "—"],
                  ["Product", inspecting.product_name || "—"],
                  ["Motherboard", inspecting.board_model || "—"],
                  ...(inspecting.disks??[]).map(d=>[d.name,[d.model,d.serial,formatBytes(d.size)].filter(Boolean).join(" · ")]),
                  ["Serial Number", inspecting.serial_number || "—"],
                  ["CPU", inspecting.cpu_model || "—"],
                  ["RAM", inspecting.ram_bytes > 0 ? formatBytes(inspecting.ram_bytes) : "—"],
                  ["Primary Disk", inspecting.disk_model ? `${inspecting.disk_model} (${formatBytes(inspecting.disk_size_bytes)})` : "—"],
                  ["Architecture", `${inspecting.arch} / ${inspecting.boot_mode.toUpperCase()}`],
                  ["Asset Tag", inspecting.asset_tag || "—"],
                  ["Last Seen", inspecting.last_seen_at ? new Date(inspecting.last_seen_at).toLocaleString() : "Never"],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                    <span className="text-slate-500">{k}</span>
                    <span className="font-medium text-right">{v}</span>
                  </div>
                ))}
                {inspecting.notes && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950 p-3 text-slate-600 dark:text-slate-300">
                    {inspecting.notes}
                  </div>
                )}
              </div>
            )}

            {inspectTab === "nics" && (
              <div className="space-y-3">
                {(inspecting.nics ?? []).map((n) => (
                  <div key={n.mac_address} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold font-mono">{n.interface_name || "nic"}</span>
                      <span className={`px-2 py-0.5 rounded-full ${n.last_carrier ? "bg-emerald-500/15 text-emerald-500" : "bg-slate-500/15 text-slate-500"}`}>
                        {n.last_carrier ? "Link UP" : "No Carrier"}
                      </span>
                    </div>
                    <div className="font-mono text-slate-500">MAC: {n.mac_address}</div>
                    <div className="text-slate-500">Driver: {n.driver || "—"} • Speed: {n.link_speed_mbps > 0 ? `${n.link_speed_mbps} Mbps` : "—"}</div>
                  </div>
                ))}
              </div>
            )}

            {inspectTab === "snapins" && (
              <div className="space-y-3 text-xs">
                {snapins.length === 0 ? (
                  <p className="text-slate-500">No snapins defined yet. Create them in Snapins & Scripts.</p>
                ) : (
                  <>
                    <div className="space-y-2">
                      {snapins.map((sn) => {
                        const checked = hostSnapinIDs.includes(sn.id);
                        return (
                          <label key={sn.id} className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setHostSnapinIDs((prev) =>
                                  checked ? prev.filter((id) => id !== sn.id) : [...prev, sn.id]
                                )
                              }
                            />
                            <Terminal className="w-4 h-4 text-indigo-500 shrink-0" />
                            <div>
                              <div className="font-semibold">{sn.name}</div>
                              <div className="text-slate-500">{sn.description || sn.run_with}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await api.setHostSnapins(inspecting.id, hostSnapinIDs);
                          onNotify(`Updated snapins for ${inspecting.name}`);
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : "Failed to save snapins", "error");
                        }
                      }}
                      className="rounded-xl bg-indigo-600 text-white px-4 py-2 font-medium cursor-pointer"
                    >
                      Save Host Snapins
                    </button>
                  </>
                )}
              </div>
            )}

            {inspectTab === "domain" && (
              <div className="space-y-4 text-xs">
                <p>Policy records only. Applying these settings requires an installed OS agent.</p>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Requested hostname change</span>
                    <span className="font-semibold">{inspecting.hostname_changer ? "Enabled" : "Disabled"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Requested domain join</span>
                    <span className="font-semibold">{inspecting.ad_join ? inspecting.ad_domain : "Disabled"}</span>
                  </div>
                  {inspecting.ad_ou && (
                    <div className="font-mono text-slate-500 break-all">OU: {inspecting.ad_ou}</div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={async () => {
                      await api.wakeHost(inspecting.id);
                      onNotify(`WoL sent to ${inspecting.name}`);
                    }}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 py-2 font-medium cursor-pointer"
                  >
                    Wake-on-LAN
                  </button>
                  <button
                    disabled={images.length === 0}
                    onClick={() => openTask(inspecting, "deploy")}
                    className="rounded-xl bg-indigo-600 text-white py-2 font-medium cursor-pointer"
                  >
                    Deploy
                  </button>
                  <button
                    disabled={images.length === 0}
                    onClick={() => openTask(inspecting, "capture")}
                    className="rounded-xl bg-amber-600 text-white py-2 font-medium cursor-pointer"
                  >
                    Capture
                  </button>
                </div>

                <div className="space-y-2 pt-2">
                  <div className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">Recent Host Tasks</div>
                  {hostTasks.map((t) => (
                    <div key={t.id} className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                      <div>
                        <span className="font-mono uppercase font-semibold">{t.type}</span> • {t.image_name}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full border ${statusColor(t.status)}`}>{t.status}</span>
                    </div>
                  ))}
                  {hostTasks.length === 0 && <p className="text-slate-500">No tasks recorded for this host.</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal title={editing ? "Edit Workstation" : "Add Workstation"} open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={saveHost} className="space-y-3 max-h-[75vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Hostname</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="lab101-pc01" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Primary MAC</label>
              <input required value={primaryMAC} onChange={(e) => setPrimaryMAC(e.target.value)} placeholder="aa:bb:cc:dd:ee:ff" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Room / Lab</label>
              <select value={roomID} onChange={(e) => setRoomID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="">Unassigned</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Boot Mode</label>
              <select value={bootMode} onChange={(e) => setBootMode(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="uefi">UEFI (snponly.efi)</option>
                <option value="bios">Legacy BIOS (undionly.kpxe)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Assigned Image</label>
              <select value={imageID} onChange={(e) => setImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="">Inherit Room Default</option>
                {images.map((i) => (
                  <option key={i.id} value={i.id}>{i.name}{i.partition_number ? ` · partition ${i.partition_number}` : ""}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Asset Tag</label>
              <input value={assetTag} onChange={(e) => setAssetTag(e.target.value)} placeholder="INV-2026-01" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Row 1, Desk 3" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
              Host enabled for deployment
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={hostnameChanger} onChange={(e) => setHostnameChanger(e.target.checked)} />
              FOG-style Requested hostname change metadata
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={adJoin} onChange={(e) => setADJoin(e.target.checked)} />
              Active Directory Domain Join metadata
            </label>
            {adJoin && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input value={adDomain} onChange={(e) => setADDomain(e.target.value)} placeholder="school.local" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs" />
                <input value={adOU} onChange={(e) => setADOU(e.target.value)} placeholder="OU=Labs,DC=school,DC=local" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs" />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Save</button>
          </div>
        </form>
      </Modal>

      <Modal title="Bulk Import Hosts (CSV)" open={csvModal} onClose={() => setCsvModal(false)}>
        <form onSubmit={importCSV} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Fallback Room (if omitted in CSV)</label>
            <select value={csvRoomID} onChange={(e) => setCsvRoomID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option value="">Unassigned</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">CSV Rows (name,mac,room)</label>
            <textarea rows={6} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCsvModal(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Import</button>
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
            <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" required />{taskModal?.mode === "deploy" ? "Overwrite the disk or partition on this workstation" : "Publish a new capture of this workstation"}</label>
            <label className="block text-xs font-medium mb-1">Image</label>
            <select required value={taskImageID} onChange={(e) => setTaskImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {images.map((i) => (
                <option key={i.id} value={i.id}>{i.name}{i.partition_number ? ` · partition ${i.partition_number}` : ""}{i.is_protected ? " (Protected)" : ""}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={taskWake} onChange={(e) => setTaskWake(e.target.checked)} />
            Send Wake-on-LAN immediately
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTaskModal(null)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Queue Task</button>
          </div>
        </form>
      </Modal>

      <Modal
        title={batchModal === "deploy" ? `Deploy to ${selectedIDs.length} Selected Hosts` : `Move ${selectedIDs.length} Selected Hosts`}
        open={!!batchModal}
        onClose={() => setBatchModal(null)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (batchModal === "deploy") {
                const res = await api.batchHosts({
                  action: "deploy",
                  host_ids: selectedIDs,
                  image_id: Number(batchImageID),
                  wake: batchWake,
                });
                onNotify(`Queued deploy for ${res.affected} hosts`);
              } else {
                const res = await api.batchHosts({
                  action: "move_room",
                  host_ids: selectedIDs,
                  room_id: batchRoomID ? Number(batchRoomID) : null,
                });
                onNotify(`Moved ${res.affected} hosts`);
              }
              setBatchModal(null);
              setSelectedIDs([]);
              onRefresh();
            } catch (err) {
              onNotify(err instanceof Error ? err.message : "Batch action failed", "error");
            }
          }}
          className="space-y-3"
        >
          {batchModal === "deploy" ? (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">Image</label>
                <select required value={batchImageID} onChange={(e) => setBatchImageID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                  {images.map((i) => (
                    <option key={i.id} value={i.id}>{i.name}{i.partition_number ? ` · partition ${i.partition_number}` : ""}</option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={batchWake} onChange={(e) => setBatchWake(e.target.checked)} />
                Wake selected hosts via WoL
              </label>
              <p>{hosts.filter(h=>selectedIDs.includes(h.id)).map(h=>h.name).join(", ")}</p>
              <label className="flex items-center gap-2 text-sm"><input required type="checkbox" />Overwrite the disk or partition on these workstations</label>
            </>
          ) : (
            <div>
              <label className="block text-xs font-medium mb-1">Destination Room</label>
              <select value={batchRoomID} onChange={(e) => setBatchRoomID(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="">Unassigned</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBatchModal(null)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Run</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmState}
        title={confirmState?.title ?? ""}
        message={confirmState?.message ?? ""}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          try {
            await confirmState.onConfirm();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Action failed", "error");
          } finally {
            setConfirmState(null);
          }
        }}
      />
    </div>
  );
}
