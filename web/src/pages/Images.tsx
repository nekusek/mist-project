import { useState } from "react";
import { ChevronDown, ChevronRight, Disc, Plus, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { Modal } from "../components/Modal";
import type { DiskImage } from "../types";
import { formatBytes } from "../utils/format";

interface Props {
  images: DiskImage[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}

export function Images({ images, onRefresh, onNotify }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [expandedID, setExpandedID] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [osType, setOSType] = useState("windows");
  const [layout, setLayout] = useState("gpt");
  const [resizable, setResizable] = useState(true);
  const [description, setDescription] = useState("");

  const createImage = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.createImage({
      name,
      os_type: osType,
      disk_layout: layout,
      resizable,
      description,
    });
    onNotify(`Image "${name}" created`);
    setModalOpen(false);
    setName("");
    setDescription("");
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Disk Images</h2>
          <p className="text-xs text-slate-500">ZSTD-compressed partclone images with automatic partition expansion.</p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Image
        </button>
      </div>

      <div className="space-y-3">
        {images.map((img) => {
          const isOpen = expandedID === img.id;
          return (
            <div
              key={img.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
            >
              <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setExpandedID(isOpen ? null : img.id)}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                  <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-500">
                    <Disc className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-semibold flex items-center gap-2">
                      {img.name}
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {img.os_type} / {img.disk_layout.toUpperCase()}
                      </span>
                      {img.resizable && (
                        <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          Auto-Resize
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Slug: <span className="font-mono">{img.slug}</span> • {img.description || "No description"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-6 text-xs">
                  <div>
                    <span className="text-slate-500 block">On Disk (ZSTD)</span>
                    <span className="font-semibold">{formatBytes(img.compressed_bytes)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Raw Size</span>
                    <span className="font-semibold">{formatBytes(img.size_bytes)}</span>
                  </div>
                  <button
                    onClick={async () => {
                      if (!confirm(`Delete image "${img.name}" and its files?`)) return;
                      await api.deleteImage(img.id);
                      onNotify(`Image "${img.name}" deleted`);
                      onRefresh();
                    }}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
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
                    <p className="text-xs text-slate-500">Not captured yet. Assign a Capture task to a host to populate this image.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {images.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
            No images defined yet. Click "New Image" to create one before capturing a workstation.
          </div>
        )}
      </div>

      <Modal title="Create Image Definition" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={createImage} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Image Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Windows 11 Pro Lab 101"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">OS Type</label>
              <select
                value={osType}
                onChange={(e) => setOSType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="windows">Windows</option>
                <option value="linux">Linux</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Disk Layout</label>
              <select
                value={layout}
                onChange={(e) => setLayout(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="gpt">GPT (UEFI)</option>
                <option value="mbr">MBR (Legacy BIOS)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Golden image with Office & VS Code"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={resizable} onChange={(e) => setResizable(e.target.checked)} />
            Auto-expand last partition on larger target disks
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer">
              Create
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
