import { useState, useEffect } from "react";
import { ChevronDown, ChevronRight, Disc, ShieldCheck, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { DiskImage, DiskUsage, NotifyFn } from "../types";
import { formatBytes } from "../utils/format";

interface Props {
  images: DiskImage[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Images({ images, onRefresh, onNotify }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DiskImage | null>(null);
  const [expandedID, setExpandedID] = useState<number | null>(null);
  const [confirmImg, setConfirmImg] = useState<DiskImage | null>(null);

  const [name, setName] = useState("");
  const [osType, setOSType] = useState("windows");
  const [layout, setLayout] = useState("gpt");
  const [volume,setVolume]=useState("");
  const [volumes,setVolumes]=useState<Record<string,DiskUsage>>({});
  useEffect(()=>{api.storage().then(setVolumes).catch(()=>onNotify("Cannot read storage locations","error"))},[images]);
  const [partition, setPartition] = useState(1);
  const [imageType, setImageType] = useState("single_disk_resizable");
  const [zstdLevel, setZstdLevel] = useState(3);
  const [resizable, setResizable] = useState(true);
  const [isProtected, setIsProtected] = useState(false);
  const [isEnabled, setIsEnabled] = useState(true);
  const [description, setDescription] = useState("");

  const openCreate = () => {
    setEditing(null);
    setName("");
    setOSType("windows");
    setLayout("gpt");
    setVolume("");
    setPartition(1);
    setImageType("single_disk_resizable");
    setZstdLevel(3);
    setResizable(true);
    setIsProtected(false);
    setIsEnabled(true);
    setDescription("");
    setModalOpen(true);
  };

  const openEdit = (img: DiskImage) => {
    setEditing(img);
    setName(img.name);
    setOSType(img.os_type);
    setLayout(img.disk_layout);
    setVolume(img.volume || "");
    setPartition(img.partition_number || 1);
    setImageType(img.image_type || "single_disk_resizable");
    setZstdLevel(img.zstd_level || 3);
    setResizable(img.resizable);
    setIsProtected(img.is_protected);
    setIsEnabled(img.is_enabled);
    setDescription(img.description);
    setModalOpen(true);
  };

  const saveImage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name,
        os_type: osType,
        disk_layout: layout,
        volume,
        image_type: imageType,
        zstd_level: zstdLevel,
        partition_number: imageType==="single_partition" ? partition : 0,
        resizable: imageType==="single_disk_resizable" && resizable,
        is_protected: isProtected,
        is_enabled: isEnabled,
        description,
      };
      if (editing) {
        await api.updateImage(editing.id, payload);
        onNotify(`Image "${name}" updated`);
      } else {
        await api.createImage(payload);
        onNotify(`Image "${name}" created`);
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save image", "error");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Disk Images</h2>
          <p className="text-xs text-slate-500">Partclone + ZSTD compressed images with protection locks, compression tuning, and partition manifests.</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Image
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(volumes).map(([name,v])=><div key={name} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
          <div className="flex justify-between gap-2"><strong>{name}</strong>{v.total_bytes ? <span>{formatBytes(v.free_bytes)} free of {formatBytes(v.total_bytes)}</span> : <strong className="text-amber-600">Offline</strong>}</div>
          <div className="mt-1 break-all font-mono text-slate-500">{v.path}</div>
        </div>)}
      </div>
      <div className="space-y-3">
        {images.map((img) => {
          const isOpen = expandedID === img.id;
          const savedPct =
            img.size_bytes > 0 && img.compressed_bytes > 0
              ? Math.max(0, Math.round((1 - img.compressed_bytes / img.size_bytes) * 100))
              : 0;
          return (
            <div key={img.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
              <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button onClick={() => setExpandedID(isOpen ? null : img.id)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                    {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                  <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-500">
                    <Disc className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-semibold flex flex-wrap items-center gap-2">
                      {img.name}
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {img.os_type} / {img.disk_layout.toUpperCase()}
                      </span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400">
                        zstd-{img.zstd_level || 3}
                      </span>
                      {img.partition_number ? <span className="text-xs text-teal-600">Partition {img.partition_number} only</span> : null}
                      {img.resizable && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          Auto-Resize
                        </span>
                      )}
                      {img.is_protected && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                          <Lock className="w-3 h-3" /> Protected
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <span className="font-mono">{img.volume || "default"} / {img.slug}</span> • {img.description || "No description"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-5 text-xs">
                  <div>
                    <span className="text-slate-500 block">On Disk</span>
                    <span className="font-semibold">{formatBytes(img.compressed_bytes)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Raw Size</span>
                    <span className="font-semibold">{formatBytes(img.size_bytes)}</span>
                  </div>
                  {savedPct > 0 && (
                    <div>
                      <span className="text-slate-500 block">Saved</span>
                      <span className="font-semibold text-emerald-500">{savedPct===100?">99":savedPct}%</span>
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    {img.captured_at&&<button title="Verify image integrity" className="p-1.5 text-teal-600" onClick={async()=>{onNotify("Checking image files…","info");try{const result=await api.verifyImage(img.id);onNotify(result.sha256?"SHA256 checks passed":"Sizes match. Legacy image has no recorded hashes.",result.sha256?"success":"info")}catch(e){onNotify(String(e),"error")}}}><ShieldCheck size={16}/></button>}
                    <button onClick={() => openEdit(img)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      disabled={img.is_protected}
                      title={img.is_protected ? "Protected image cannot be deleted" : "Delete image"}
                      onClick={() => setConfirmImg(img)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {isOpen && (
                <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4">
                  {img.manifest && img.manifest.partitions.length > 0 ? (
                    <table className="w-full text-xs text-left">
                      <thead className="text-slate-500 uppercase">
                        <tr>
                          <th className="py-1.5">#</th>
                          <th className="py-1.5">File</th>
                          <th className="py-1.5">Filesystem</th>
                          <th className="py-1.5">Raw Size</th>
                          <th className="py-1.5">Compressed</th>
                          <th className="py-1.5">Resizable</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {img.manifest.partitions.map((p) => (
                          <tr key={p.number}>
                            <td className="py-1.5 font-mono">{p.number}</td>
                            <td className="py-1.5 font-mono">{p.file_name}</td>
                            <td className="py-1.5">{p.filesystem}</td>
                            <td className="py-1.5">{formatBytes(p.size_bytes)}</td>
                            <td className="py-1.5">{formatBytes(p.compressed_bytes)}</td>
                            <td className="py-1.5">{p.resizable ? "Yes" : "No"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-xs text-slate-500">Not captured yet. Assign a Capture task to a workstation to populate this image.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {images.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
            No images defined yet. Click "New Image" to create one before capturing a workstation.
          </div>
        )}
      </div>

      <Modal title={editing ? "Edit Image Definition" : "Create Image Definition"} open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={saveImage} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Image Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Windows 11 Pro Lab 101" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">OS Type</label>
              <select value={osType} onChange={(e) => setOSType(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="windows">Windows</option>
                <option value="linux">Linux</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Disk Layout</label>
              <select value={layout} onChange={(e) => setLayout(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="gpt">GPT (UEFI)</option>
                <option value="mbr">MBR (Legacy BIOS)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Image type</label>
              <select disabled={!!editing?.captured_at && editing.image_type==="single_partition"} value={imageType} onChange={(e) => setImageType(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="single_disk_resizable">Single Disk - Resizable</option>
                <option disabled={!!editing?.captured_at && editing.image_type!=="single_partition"} value="single_partition">Single partition · fixed size</option>
                <option value="single_disk_non_resizable">Single Disk - Fixed</option>
                {imageType==="all_disks"&&<option value="all_disks">Legacy definition · single disk only</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">ZSTD Compression (1–19)</label>
              <input type="number" min={1} max={19} value={zstdLevel} onChange={(e) => setZstdLevel(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Golden image with Office & VS Code" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
          </div>
          {!editing && <label className="block text-xs">Storage location
            <select className="field" value={volume} onChange={e=>setVolume(e.target.value)}>
            <option value="">default</option>
            {Object.entries(volumes).filter(([k])=>k!=="default").map(([k,v])=><option key={k} value={k} disabled={!v.total_bytes}>{k} · {v.total_bytes?formatBytes(v.free_bytes)+" free":"offline"}</option>)}
            </select></label>}
          {imageType==="single_partition" && <label className="block text-xs">Partition number
            <input className="field" required type="number" min={1} max={128} disabled={!!editing?.captured_at} value={partition} onChange={e=>setPartition(Number(e.target.value))}/>
            Restore requires a matching partition, filesystem, sector size and partition type. The partition table stays intact.
          </label>}
          <div className="space-y-1.5 pt-1 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" disabled={imageType!=="single_disk_resizable"} checked={imageType==="single_disk_resizable" && resizable} onChange={(e) => setResizable(e.target.checked)} />
              Auto-expand last partition on larger target disks
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={isProtected} onChange={(e) => setIsProtected(e.target.checked)} />
              Protect image (block accidental overwrite or deletion)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={isEnabled} onChange={(e) => setIsEnabled(e.target.checked)} />
              Enabled in PXE Quick Image menu
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">Save</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmImg}
        title={`Delete ${confirmImg?.name ?? ""}`}
        message="Remove this definition and its task history? Image files will be retained on the server."
        onCancel={() => setConfirmImg(null)}
        onConfirm={async () => {
          if (!confirmImg) return;
          try {
            await api.deleteImage(confirmImg.id);
            onNotify(`Image "${confirmImg.name}" deleted`);
            onRefresh();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Failed to delete image", "error");
          } finally {
            setConfirmImg(null);
          }
        }}
      />
    </div>
  );
}
