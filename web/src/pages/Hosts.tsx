import { LocalBoot, bootSummary } from "../components/LocalBoot";
import { HostDisks, diskLabel } from "../components/HostDisks";
import { tr } from "../i18n";
import { useEffect, useState } from "react";
import {
  Download,
  FileDown,
  FileUp,
  Network,
  Pencil,
  Plus,
  Power,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { GroupEditor, GroupSelect } from "../components/HostGroups";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type {
  NetInterfaceInfo,
  MulticastDefaults,
  DiskImage,
  Host,
  HostGroup,
  NotifyFn,
  Snapin,
  Task,
} from "../types";
import { formatBytes, statusColor } from "../utils/format";

export type HostAction = "new" | "import" | "deploy" | "capture" | "multicast";
interface Props {
  groups: HostGroup[];
  manageGroups: boolean;
  intent?: HostAction;
  interfaces: NetInterfaceInfo[];
  allowPartialGroup: boolean;
  dualBoot?: string;
  defaults: MulticastDefaults | null;
  hosts: Host[];
  images: DiskImage[];
  snapins: Snapin[];
  tasks: Task[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Hosts({
  groups,
  manageGroups,
  interfaces,
  defaults,
  dualBoot,
  allowPartialGroup,
  hosts,
  intent,
  images,
  snapins,
  tasks,
  onRefresh,
  onNotify,
}: Props) {
  const [multi, setMulti] = useState(false);
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [selectedIDs, setSelectedIDs] = useState<number[]>([]);
  const [modalOpen, setModalOpen] = useState(intent === "new");
  const [editing, setEditing] = useState<Host | null>(null);
  const [inspecting, setInspecting] = useState<Host | null>(null);
  const [inspectTab, setInspectTab] = useState<"hw" | "nics" | "snapins" | "domain">("hw");
  const [hostSnapinIDs, setHostSnapinIDs] = useState<number[]>([]);

  const [name, setName] = useState("");
  const [primaryMAC, setPrimaryMAC] = useState("");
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

  const [batchModal, setBatchModal] = useState(false);
  const [batchImageID, setBatchImageID] = useState("");
  const [batchWake, setBatchWake] = useState(true);

  const [csvModal, setCsvModal] = useState(intent === "import");
  const [csvText, setCsvText] = useState("name,mac\n");

  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  useEffect(() => {
    if (!inspecting) return;
    api
      .getHostSnapins(inspecting.id)
      .then((res) => setHostSnapinIDs(res.snapin_ids ?? []))
      .catch(() => setHostSnapinIDs([]));
  }, [inspecting]);

  const [groupID, setGroupID] = useState(0);
  const [pickerGroup, setPickerGroup] = useState(0);
  const activeGroup = groups.find((g) => g.id === groupID);
  const selectGroup = (id: number) => {
    setSearch("");
    setGroupID(id);
    setPage(0);
    setSelectedIDs([]);
  };
  const filtered = hosts.filter((h) => {
    if (groupID && !activeGroup?.host_ids.includes(h.id)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      h.name.toLowerCase().includes(q) ||
      h.primary_mac.toLowerCase().includes(q) ||
      h.nics?.some((n) => n.mac_address.includes(q.replaceAll("-", ":"))) ||
      (h.ip_address || "").toLowerCase().includes(q) ||
      (h.asset_tag || "").toLowerCase().includes(q) ||
      (h.product_name || "").toLowerCase().includes(q)
    );
  });

  filtered.sort((a, b) =>
    sort === "seen"
      ? (b.last_seen_at ?? "").localeCompare(a.last_seen_at ?? "")
      : a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / 25));
  const index = Math.min(page, pages - 1);
  useEffect(() => {
    setPage(0);
    setSelectedIDs([]);
  }, [search]);
  const enabledIDs = filtered.filter((h) => h.enabled).map((h) => h.id);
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
        room_id: editing?.room_id ?? null,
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
        payload.local_boot = editing.local_boot ?? "";
        payload.capture_disk_id = editing.capture_disk_id ?? "";
        payload.deploy_disk_id = editing.deploy_disk_id ?? "";
        const upd = await api.updateHost(editing.id, payload);
        if (inspecting?.id === upd.id) setInspecting(upd);
        onNotify(tr('Host "{0}" updated', name));
      } else {
        await api.createHost(payload);
        onNotify(tr('Host "{0}" added', name));
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? tr(err.message) : tr("Failed to save host"), "error");
    }
  };

  const deployable = images.filter((i) => i.is_enabled && i.captured_at);
  const writable = images.filter((i) => i.is_enabled && !i.is_protected);
  const [picker, setPicker] = useState(
    intent === "deploy" || intent === "capture" || intent === "multicast" ? intent : null,
  );
  const openTask = (host: Host, mode: "deploy" | "capture") => {
    const disks = host.disks ?? [];
    const selected = host[`${mode}_disk_id`];
    if (selected ? !disks.some((disk) => disk.id === selected) : disks.filter((disk) => disk.id).length > 1) {
      setPicker(null);
      setInspecting(null);
      openEdit(host);
      onNotify(tr("Select the disk, save the computer, then start the task again."), "error");
      return;
    }
    const options = mode === "deploy" ? deployable : writable;
    const defaultImg = options.find((i) => i.id === host.image_id)?.id;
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
        onNotify(tr("Deploy queued for {0}", taskModal.host.name));
      } else {
        await api.captureHost(taskModal.host.id, Number(taskImageID), taskWake);
        onNotify(tr("Capture queued for {0}", taskModal.host.name));
      }
      setTaskModal(null);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Failed to queue task"), "error");
    }
  };

  const importCSV = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.importHostsCSV(csvText);
      onNotify(tr("Imported {0} hosts", res.imported));
      setCsvModal(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("CSV import failed"), "error");
    }
  };

  const hostTasks = inspecting ? tasks.filter((t) => t.host_id === inspecting.id).slice(0, 6) : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">
          {tr("Host Management")} <small>({filtered.length})</small>
        </h1>
        <select
          aria-label={tr("Sort workstations")}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="text-xs bg-transparent"
        >
          <option value="name">{tr("Name")}</option>
          <option value="seen">{tr("Recently seen")}</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("Search host, MAC, IP, asset tag...")}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm w-64"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/v1/hosts/export"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium"
          >
            <FileDown className="w-4 h-4" /> {tr("Export CSV")}{" "}
          </a>
          <button
            onClick={() => setCsvModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium cursor-pointer"
          >
            <FileUp className="w-4 h-4" /> {tr("Import CSV")}{" "}
          </button>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" /> {tr("Add Host")}{" "}
          </button>
        </div>
      </div>

      {(manageGroups || groups.length > 0) && (
        <div className="flex items-center gap-2 flex-wrap">
          <GroupSelect groups={groups} value={groupID} onChange={selectGroup} />
          {manageGroups && (
            <GroupEditor
              active={activeGroup}
              hosts={hosts}
              selected={selectedIDs}
              onRefresh={onRefresh}
              onChange={selectGroup}
              onNotify={onNotify}
            />
          )}
          {activeGroup && manageGroups && (
            <>
              <button
                className="primary"
                disabled={!enabledIDs.length || !deployable.length}
                onClick={() => {
                  setSelectedIDs(enabledIDs);
                  setBatchImageID("");
                  setBatchWake(true);
                  setBatchModal(true);
                }}
              >
                <Download size={15} />
                {tr("Deploy to group")} ({enabledIDs.length})
              </button>
              <button
                className="secondary"
                disabled={!enabledIDs.length || !deployable.length}
                onClick={() => {
                  setSelectedIDs(enabledIDs);
                  setMulti(true);
                }}
              >
                Multicast ({enabledIDs.length})
              </button>
              <small className="text-slate-500">{tr("Only enabled computers matching the filter")}</small>
            </>
          )}
        </div>
      )}
      {selectedIDs.length > 0 && (
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-indigo-700 dark:text-indigo-300">
            {selectedIDs.length} {tr("workstation(s) selected")}{" "}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={async () => {
                try {
                  const res = await api.batchHosts({ action: "wol", host_ids: selectedIDs });
                  onNotify(tr("Sent Wake-on-LAN to {0} hosts", res.affected));
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : tr("Batch WoL failed"), "error");
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-3 py-1.5 font-medium cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" /> {tr("Wake Selected")}{" "}
            </button>
            <button
              disabled={!deployable.length}
              onClick={() => {
                setBatchImageID("");
                setBatchWake(true);
                setBatchModal(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 text-white px-3 py-1.5 font-medium disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> {tr("Deploy Selected")}{" "}
            </button>
            <button className="px-3 py-1.5 bg-teal-700 text-white rounded-lg" onClick={() => setMulti(true)}>
              Multicast
            </button>
            <button
              onClick={() =>
                setConfirmState({
                  title: tr("Delete Selected Hosts"),
                  message: tr("Permanently delete {0} selected workstation(s)?", selectedIDs.length),
                  onConfirm: async () => {
                    const res = await api.batchHosts({ action: "delete", host_ids: selectedIDs });
                    setSelectedIDs([]);
                    onNotify(tr("Deleted {0} hosts", res.affected));
                    onRefresh();
                  },
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 text-white px-3 py-1.5 font-medium cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> {tr("Delete")}{" "}
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3 w-8">
                <input
                  aria-label={tr("Select all matching hosts")}
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                />
              </th>
              <th className="px-4 py-3">{tr("Workstation")}</th>
              <th className="px-4 py-3">{tr("Assigned image")}</th>
              <th className="px-4 py-3">{tr("Network")}</th>
              <th className="px-4 py-3">{tr("Hardware & Disk")}</th>
              <th className="px-4 py-3">{tr("AD / Tag")}</th>
              <th className="px-4 py-3 text-right">{tr("Actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.slice(index * 25, index * 25 + 25).map((h) => (
              <tr
                key={h.id}
                onClick={() => {
                  setInspecting(h);
                  setInspectTab("hw");
                }}
                className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
              >
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <input
                    aria-label={tr("Select {0}", h.name)}
                    type="checkbox"
                    checked={selectedIDs.includes(h.id)}
                    onChange={() => toggleSelectOne(h.id)}
                  />
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${h.enabled ? "bg-emerald-500" : "bg-slate-400"}`}
                    />
                    {h.name}
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {h.boot_mode}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-500 mt-0.5">
                    {h.primary_mac} • {h.ip_address || tr("no IP")}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs">
                  {images.find((i) => i.id === h.image_id)?.name || (
                    <span className="text-slate-400">{tr("Unassigned")}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {(h.nics && h.nics.length > 0
                      ? h.nics
                      : [
                          {
                            id: 0,
                            host_id: h.id,
                            mac_address: h.primary_mac,
                            interface_name: "pxe",
                            link_speed_mbps: 0,
                            driver: "",
                            is_primary: true,
                            last_carrier: false,
                          },
                        ]
                    ).map((n) => (
                      <span
                        key={n.mac_address}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-mono"
                      >
                        <Network
                          className={`w-3 h-3 ${n.last_carrier ? "text-emerald-500" : "text-slate-400"}`}
                        />
                        {n.interface_name || "nic"}{" "}
                        {n.link_speed_mbps > 0
                          ? `${n.link_speed_mbps >= 1000 ? `${n.link_speed_mbps / 1000}G` : `${n.link_speed_mbps}M`}`
                          : ""}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                  <div>{h.product_name || "—"}</div>
                  {h.boot_mode === "uefi" && <div className="font-medium">{bootSummary(h, dualBoot)}</div>}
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
                          onNotify(tr("WoL sent to {0}", h.name));
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : tr("WoL failed"), "error");
                        }
                      }}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-500 cursor-pointer"
                    >
                      <Power className="w-4 h-4" />
                    </button>
                    <button
                      title={tr("Deploy Image (Unicast)")}
                      disabled={!h.enabled || !deployable.length}
                      onClick={() => openTask(h, "deploy")}
                      className="host-action text-indigo-500 disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="w-4 h-4" /> {tr("Deploy")}{" "}
                    </button>
                    <button
                      title={tr("Capture Image")}
                      disabled={!h.enabled || !writable.length}
                      onClick={() => openTask(h, "capture")}
                      className="host-action text-amber-600 disabled:opacity-40 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" /> {tr("Capture")}{" "}
                    </button>
                    <button
                      title={tr("Edit Workstation")}
                      onClick={() => openEdit(h)}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() =>
                        setConfirmState({
                          title: tr("Delete {0}", h.name),
                          message: tr(
                            'Remove workstation "{0}" ({1}) from inventory?',
                            h.name,
                            h.primary_mac,
                          ),
                          onConfirm: async () => {
                            await api.deleteHost(h.id);
                            if (inspecting?.id === h.id) setInspecting(null);
                            onNotify(tr('Host "{0}" deleted', h.name));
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
                  {" "}
                  {tr(
                    "No hosts found. PXE-boot a machine and choose Quick/Full Registration, or import a CSV.",
                  )}{" "}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex gap-4 justify-end">
          <button className="disabled:opacity-40" disabled={!index} onClick={() => setPage(index - 1)}>
            {tr("Previous")}
          </button>
          {index + 1} / {pages}
          <button
            className="disabled:opacity-40"
            disabled={index >= pages - 1}
            onClick={() => setPage(index + 1)}
          >
            {tr("Next")}
          </button>
        </div>
      )}
      <Modal
        title={
          picker === "deploy"
            ? tr("Deploy image")
            : picker === "capture"
              ? tr("Capture image")
              : tr("Start multicast")
        }
        open={!!picker}
        onClose={() => setPicker(null)}
      >
        {!(picker === "capture" ? writable : deployable).length ? (
          <p>
            {picker === "capture"
              ? tr("Create an enabled, unprotected image in Images first.")
              : tr("Capture and enable an image in Images first.")}
          </p>
        ) : !hosts.some((h) => h.enabled) ? (
          <p>{tr("Register a host using PXE or choose Add host first.")}</p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const ids = new FormData(e.currentTarget).getAll("host").map(Number);
              const targets = hosts.filter((h) => h.enabled && ids.includes(h.id));
              if (!targets.length || !picker) {
                onNotify(tr("Select a host first"), "error");
                return;
              }
              setPicker(null);
              if (picker === "multicast" || targets.length > 1) {
                setSelectedIDs(targets.map((h) => h.id));
                if (picker === "multicast") setMulti(true);
                else {
                  setBatchImageID("");
                  setBatchModal(true);
                }
              } else openTask(targets[0], picker);
            }}
          >
            <p>
              {picker === "capture" ? tr("Choose the source computer.") : tr("Choose destination computers.")}
            </p>
            {picker !== "capture" && groups.length > 0 && (
              <GroupSelect groups={groups} value={pickerGroup} onChange={setPickerGroup} />
            )}
            {picker !== "capture" && (
              <button
                className="text-indigo-600 underline"
                type="button"
                onClick={(e) =>
                  e.currentTarget.form
                    ?.querySelectorAll<HTMLInputElement>('input[name="host"]')
                    .forEach((el) => (el.checked = true))
                }
              >
                {tr("Select all enabled hosts")}
              </button>
            )}
            <div className="max-h-64 overflow-auto" key={pickerGroup}>
              {hosts
                .filter(
                  (h) =>
                    h.enabled &&
                    (!pickerGroup || groups.find((g) => g.id === pickerGroup)?.host_ids.includes(h.id)),
                )
                .map((h) => (
                  <label key={h.id} className="flex items-center gap-2 py-2 border-b border-slate-200">
                    <input
                      type={picker === "capture" ? "radio" : "checkbox"}
                      name="host"
                      defaultChecked={
                        !!pickerGroup && groups.find((g) => g.id === pickerGroup)?.host_ids.includes(h.id)
                      }
                      value={h.id}
                      required={picker === "capture"}
                    />
                    {h.name}
                    <span className="ml-auto font-mono text-xs">{h.primary_mac}</span>
                  </label>
                ))}
            </div>
            <button type="submit" className="rounded-lg px-4 py-2 text-white bg-indigo-600">
              {tr("Choose image →")}
            </button>
          </form>
        )}
      </Modal>
      <Modal
        title={tr("Multicast deployment")}
        open={multi}
        onClose={() => {
          setMulti(false);
          setSelectedIDs([]);
        }}
      >
        <form
          className="grid gap-3 text-xs"
          onSubmit={async (e) => {
            e.preventDefault();
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            try {
              await api.startMulticast({
                ...fields,
                host_ids: selectedIDs,
                wake_hosts: !!fields.wake_hosts,
                image_id: Number(fields.image_id),
                port: Number(fields.port),
                min_receivers: Number(fields.min_receivers),
                max_wait_sec: Number(fields.max_wait_sec),
                ttl: Number(fields.ttl),
              });
              setMulti(false);
              setSelectedIDs([]);
              onRefresh();
              onNotify(tr("Multicast session created"));
            } catch (e) {
              onNotify(String(e), "error");
            }
          }}
        >
          <label>
            {tr("Session name")}
            <input className="field" name="name" required maxLength={100} />
          </label>
          <label>
            {tr("Image")}
            <select name="image_id" required className="field">
              <option value="">{tr("Select a captured image")}</option>
              {images
                .filter((i) => i.captured_at && i.is_enabled)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.partition_number ? tr(" · partition {0}", i.partition_number) : ""}
                  </option>
                ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              {tr("Interface")}
              <select name="interface" className="field" defaultValue={defaults?.interface}>
                <option value="">{tr("Auto")}</option>
                {interfaces.map((n) => (
                  <option key={n.name}>{n.name}</option>
                ))}
              </select>
            </label>
            <label>
              {tr("Multicast group")}
              <input className="field" name="mcast_addr" defaultValue={defaults?.address ?? "239.10.10.10"} />
            </label>
            <label>
              {tr("Base port")}
              <input
                className="field"
                type="number"
                step={2}
                min={1024}
                name="port"
                placeholder={tr("Auto")}
              />
            </label>
            <label>
              {tr("Minimum clients")}
              <input
                className="field"
                type="number"
                min={1}
                required
                name="min_receivers"
                defaultValue={allowPartialGroup && defaults ? Math.min(defaults.min_receivers, selectedIDs.length) : selectedIDs.length}
                max={selectedIDs.length}
              />
            </label>
            <label>
              {tr("Wait (seconds)")}
              <input
                className="field"
                type="number"
                min={10}
                max={3600}
                name="max_wait_sec"
                defaultValue={defaults?.max_wait_sec ?? 120}
              />
            </label>
            <label>
              TTL
              <input
                className="field"
                type="number"
                min={1}
                max={255}
                name="ttl"
                defaultValue={defaults?.ttl ?? 1}
              />
            </label>
          </div>
          <label>
            {tr("Bitrate limit")}
            <input
              className="field"
              name="max_bitrate"
              placeholder={tr("Unlimited")}
              defaultValue={defaults?.max_bitrate}
            />
          </label>
          <label>
            <input type="checkbox" name="wake_hosts" defaultChecked /> {tr("Send Wake-on-LAN")}
          </label>
          <div className="max-h-24 overflow-auto">
            {hosts
              .filter((h) => selectedIDs.includes(h.id))
              .map((h) => h.name)
              .join(", ")}
          </div>
          <label>
            <input type="checkbox" required /> {tr("Overwrite the disk or partition on")} {selectedIDs.length}{" "}
            {tr("selected workstations")}
          </label>
          <button className="bg-indigo-600 text-white rounded-lg py-2">{tr("Start multicast")}</button>
        </form>
      </Modal>
      {inspecting && (
        <div
          className="drawer-layer fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-xs"
          onClick={() => setInspecting(null)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold">{inspecting.name}</h3>
                <p className="text-xs font-mono text-slate-500">{inspecting.primary_mac}</p>
              </div>
              <button
                onClick={() => setInspecting(null)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-medium">
              {(["hw", "nics", "snapins", "domain"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setInspectTab(t)}
                  className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                    inspectTab === t
                      ? "bg-indigo-600 text-white"
                      : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {t === "hw"
                    ? tr("Hardware")
                    : t === "nics"
                      ? tr("Dual-NIC")
                      : t === "snapins"
                        ? tr("Snapins")
                        : tr("Policy & Tasks")}
                </button>
              ))}
            </div>

            {inspectTab === "hw" && (
              <div className="space-y-3 text-xs">
                {[
                  [tr("Manufacturer"), inspecting.manufacturer || "—"],
                  [tr("Product"), inspecting.product_name || "—"],
                  [tr("Motherboard"), inspecting.board_model || "—"],
                  ...(inspecting.boot_mode === "uefi" ? [[tr("UEFI boot"), bootSummary(inspecting, dualBoot)]] : []),
                  [tr("Capture source"), diskLabel(inspecting, "capture")],
                  [tr("Deployment target"), diskLabel(inspecting, "deploy")],
                  ...(inspecting.disks ?? []).map((d) => [
                    d.name,
                    [d.model, d.serial, formatBytes(d.size)].filter(Boolean).join(" · "),
                  ]),
                  [tr("Serial Number"), inspecting.serial_number || "—"],
                  [tr("CPU"), inspecting.cpu_model || "—"],
                  ["RAM", inspecting.ram_bytes > 0 ? formatBytes(inspecting.ram_bytes) : "—"],
                  [
                    tr("Primary Disk"),
                    inspecting.disk_model
                      ? `${inspecting.disk_model} (${formatBytes(inspecting.disk_size_bytes)})`
                      : "—",
                  ],
                  [tr("Architecture"), `${inspecting.arch} / ${inspecting.boot_mode.toUpperCase()}`],
                  [tr("Asset Tag"), inspecting.asset_tag || "—"],
                  [
                    tr("Last Seen"),
                    inspecting.last_seen_at
                      ? new Date(inspecting.last_seen_at).toLocaleString(document.documentElement.lang)
                      : tr("Never"),
                  ],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800/70"
                  >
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
                  <div
                    key={n.mac_address}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold font-mono">{n.interface_name || "nic"}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full ${n.last_carrier ? "bg-emerald-500/15 text-emerald-500" : "bg-slate-500/15 text-slate-500"}`}
                      >
                        {n.last_carrier ? tr("Link UP") : tr("No Carrier")}
                      </span>
                    </div>
                    <div className="font-mono text-slate-500">MAC: {n.mac_address}</div>
                    <div className="text-slate-500">
                      {tr("Driver:")} {n.driver || "—"} {tr("• Speed:")}{" "}
                      {n.link_speed_mbps > 0 ? `${n.link_speed_mbps} Mbps` : "—"}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {inspectTab === "snapins" && (
              <div className="space-y-3 text-xs">
                {snapins.length === 0 ? (
                  <p className="text-slate-500">
                    {tr("No snapins defined yet. Create them in Snapins & Scripts.")}
                  </p>
                ) : (
                  <>
                    <div className="space-y-2">
                      {snapins.map((sn) => {
                        const checked = hostSnapinIDs.includes(sn.id);
                        return (
                          <label
                            key={sn.id}
                            className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setHostSnapinIDs((prev) =>
                                  checked ? prev.filter((id) => id !== sn.id) : [...prev, sn.id],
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
                          onNotify(tr("Updated snapins for {0}", inspecting.name));
                        } catch (err) {
                          onNotify(
                            err instanceof Error ? err.message : tr("Failed to save snapins"),
                            "error",
                          );
                        }
                      }}
                      className="rounded-xl bg-indigo-600 text-white px-4 py-2 font-medium cursor-pointer"
                    >
                      {" "}
                      {tr("Save Host Snapins")}{" "}
                    </button>
                  </>
                )}
              </div>
            )}

            {inspectTab === "domain" && (
              <div className="space-y-4 text-xs">
                <p>{tr("Policy records only. Applying these settings requires an installed OS agent.")}</p>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tr("Requested hostname change")}</span>
                    <span className="font-semibold">
                      {inspecting.hostname_changer ? tr("Enabled") : tr("Disabled")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tr("Requested domain join")}</span>
                    <span className="font-semibold">
                      {inspecting.ad_join ? inspecting.ad_domain : tr("Disabled")}
                    </span>
                  </div>
                  {inspecting.ad_ou && (
                    <div className="font-mono text-slate-500 break-all">OU: {inspecting.ad_ou}</div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={async () => {
                      await api.wakeHost(inspecting.id);
                      onNotify(tr("WoL sent to {0}", inspecting.name));
                    }}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 py-2 font-medium cursor-pointer"
                  >
                    Wake-on-LAN
                  </button>
                  <button
                    disabled={!deployable.length}
                    onClick={() => openTask(inspecting, "deploy")}
                    className="rounded-xl bg-indigo-600 text-white py-2 font-medium cursor-pointer"
                  >
                    {" "}
                    {tr("Deploy")}{" "}
                  </button>
                  <button
                    disabled={!deployable.length}
                    onClick={() => openTask(inspecting, "capture")}
                    className="rounded-xl bg-amber-600 text-white py-2 font-medium cursor-pointer"
                  >
                    {" "}
                    {tr("Capture")}{" "}
                  </button>
                </div>

                <div className="space-y-2 pt-2">
                  <div className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">
                    {tr("Recent Host Tasks")}
                  </div>
                  {hostTasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2"
                    >
                      <div>
                        <span className="font-mono uppercase font-semibold">{tr(t.type)}</span> •{" "}
                        {t.image_name}
                      </div>
                      <span className={`px-2 py-0.5 rounded-full border ${statusColor(t.status)}`}>
                        {tr(t.status)}
                      </span>
                    </div>
                  ))}
                  {hostTasks.length === 0 && (
                    <p className="text-slate-500">{tr("No tasks recorded for this host.")}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal
        title={editing ? tr("Edit Workstation") : tr("Add Workstation")}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={saveHost} className="space-y-3 max-h-[75vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Hostname")}</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr("lab101-pc01")}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Primary MAC")}</label>
              <input
                required
                value={primaryMAC}
                onChange={(e) => setPrimaryMAC(e.target.value)}
                placeholder="aa:bb:cc:dd:ee:ff"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Boot Mode")}</label>
              <select
                value={bootMode}
                onChange={(e) => setBootMode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="uefi">UEFI (snponly.efi)</option>
                <option value="bios">Legacy BIOS (undionly.kpxe)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Assigned Image")}</label>
              <select
                value={imageID}
                onChange={(e) => setImageID(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="">{tr("No image assigned")}</option>
                {images.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                    {i.partition_number ? tr(" · partition {0}", i.partition_number) : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {editing && bootMode === "uefi" && <LocalBoot dualBoot={dualBoot} host={editing} onChange={setEditing} />}
          {editing && <HostDisks host={editing} onChange={setEditing} />}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Asset Tag")}</label>
              <input
                value={assetTag}
                onChange={(e) => setAssetTag(e.target.value)}
                placeholder="INV-2026-01"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Notes")}</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tr("Row 1, Desk 3")}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{" "}
              {tr("Host enabled for deployment")}{" "}
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={hostnameChanger}
                onChange={(e) => setHostnameChanger(e.target.checked)}
              />{" "}
              {tr("FOG-style Requested hostname change metadata")}{" "}
            </label>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={adJoin} onChange={(e) => setADJoin(e.target.checked)} />{" "}
              {tr("Active Directory Domain Join metadata")}{" "}
            </label>
            {adJoin && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input
                  value={adDomain}
                  onChange={(e) => setADDomain(e.target.value)}
                  placeholder={tr("school.local")}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={adOU}
                  onChange={(e) => setADOU(e.target.value)}
                  placeholder="OU=Workstations,DC=school,DC=local"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Save")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal title={tr("Bulk Import Hosts (CSV)")} open={csvModal} onClose={() => setCsvModal(false)}>
        <form onSubmit={importCSV} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">{tr("CSV Rows (name,mac)")}</label>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCsvModal(false)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Import")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={
          taskModal?.mode === "deploy"
            ? tr("Unicast Deploy — {0}", taskModal.host.name)
            : tr("Capture Image — {0}", taskModal?.host.name ?? "")
        }
        open={!!taskModal}
        onClose={() => setTaskModal(null)}
      >
        <form onSubmit={submitTask} className="space-y-3">
          {taskModal && (
            <div className="text-sm break-words">
              <strong className="block">{taskModal.mode === "capture" ? tr("Capture source") : tr("Deployment target")}</strong>
              {diskLabel(taskModal.host, taskModal.mode)}
            </div>
          )}
          <div>
            <label className="flex items-center gap-2 text-sm mb-3">
              <input type="checkbox" required />
              {taskModal?.mode === "deploy"
                ? tr("Overwrite the disk or partition on this workstation")
                : tr("Publish a new capture of this workstation")}
            </label>
            <label className="block text-xs font-medium mb-1">{tr("Image")}</label>
            <select
              required
              value={taskImageID}
              onChange={(e) => setTaskImageID(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">{tr("Select an image")}</option>
              {(taskModal?.mode === "deploy" ? deployable : writable).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                  {i.partition_number ? tr(" · partition {0}", i.partition_number) : ""}
                  {i.is_protected ? tr(" (Protected)") : ""}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={taskWake} onChange={(e) => setTaskWake(e.target.checked)} />{" "}
            {tr("Send Wake-on-LAN immediately")}{" "}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTaskModal(null)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Queue Task")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={tr("Deploy to {0} selected hosts", selectedIDs.length)}
        open={!!batchModal}
        onClose={() => {
          setBatchModal(false);
          setSelectedIDs([]);
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await api.batchHosts({
                action: "deploy",
                host_ids: selectedIDs,
                image_id: Number(batchImageID),
                wake: batchWake,
              });
              onNotify(tr("Queued deploy for {0} hosts", res.affected));
              setBatchModal(false);
              setSelectedIDs([]);
              onRefresh();
            } catch (err) {
              onNotify(err instanceof Error ? err.message : tr("Batch action failed"), "error");
            }
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Image")}</label>
            <select
              required
              value={batchImageID}
              onChange={(e) => setBatchImageID(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="">{tr("Select a captured image")}</option>
              {deployable.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                  {i.partition_number ? tr(" · partition {0}", i.partition_number) : ""}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={batchWake} onChange={(e) => setBatchWake(e.target.checked)} />{" "}
            {tr("Wake selected hosts via WoL")}{" "}
          </label>
          <p>
            {hosts
              .filter((h) => selectedIDs.includes(h.id))
              .map((h) => h.name)
              .join(", ")}
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input required type="checkbox" />
            {tr("Overwrite the disk or partition on these workstations")}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setBatchModal(false);
                setSelectedIDs([]);
              }}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Run")}
            </button>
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
            onNotify(err instanceof Error ? err.message : tr("Action failed"), "error");
          } finally {
            setConfirmState(null);
          }
        }}
      />
    </div>
  );
}
