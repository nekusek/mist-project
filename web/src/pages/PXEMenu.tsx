import { useEffect, useState } from "react";
import { Code2, Image as ImageIcon, MonitorPlay, Save, Trash2, Upload } from "lucide-react";
import { api } from "../api/client";
import type { NotifyFn, PXESettings } from "../types";

interface Props {
  onNotify: NotifyFn;
}

export function PXEMenu({ onNotify }: Props) {
  const [pxe, setPXE] = useState<PXESettings>({
    menu_title: "Mist Project Boot Console",
    timeout_sec: 8,
    default_item: "local",
    theme: "midnight",
    deploy_pin: "",
    kernel_args: "",
    show_quick_image: true,
    show_capture: true,
    show_multicast: true,
    show_diag: true,
    use_background: true,
  });
  const [customBG, setCustomBG] = useState(false);
  const [preview, setPreview] = useState("");
  const [bgVersion, setBgVersion] = useState(1);

  const load = async () => {
    const [res, prev] = await Promise.all([api.pxeSettings(), api.pxePreview()]);
    setPXE(res.pxe);
    setCustomBG(res.custom_background);
    setPreview(prev.script);
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updatePXESettings(pxe);
      const prev = await api.pxePreview();
      setPreview(prev.script);
      setBgVersion((v) => v + 1);
      onNotify("PXE Boot Menu configuration saved");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save PXE settings", "error");
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await api.uploadPXEBG(file);
      setCustomBG(true);
      setBgVersion((v) => v + 1);
      onNotify("Custom PXE PNG background uploaded");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "PNG upload failed", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">PXE Boot Menu Studio</h2>
        <p className="text-xs text-slate-500">Customize the iPXE workstation boot menu, PIN security, kernel parameters, visual splash screen, and live `#!ipxe` preview.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <form onSubmit={save} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xs">
          <div>
            <label className="block text-xs font-medium mb-1">Menu Header Title</label>
            <input
              value={pxe.menu_title}
              onChange={(e) => setPXE({ ...pxe, menu_title: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Timeout (sec)</label>
              <input
                type="number"
                min={2}
                max={60}
                value={pxe.timeout_sec}
                onChange={(e) => setPXE({ ...pxe, timeout_sec: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Default Action</label>
              <select
                value={pxe.default_item}
                onChange={(e) => setPXE({ ...pxe, default_item: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="local">Local Disk</option>
                <option value="quickreg">Quick Register</option>
                <option value="fullreg">Full Register</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Splash Theme</label>
              <select
                value={pxe.theme}
                onChange={(e) => setPXE({ ...pxe, theme: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="midnight">Midnight Indigo</option>
                <option value="ocean">Ocean Cyan</option>
                <option value="emerald">Emerald Matrix</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Deploy / Capture PIN Lock</label>
              <input
                value={pxe.deploy_pin}
                onChange={(e) => setPXE({ ...pxe, deploy_pin: e.target.value })}
                placeholder="Blank = unlocked"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Extra Kernel Args</label>
              <input
                value={pxe.kernel_args}
                onChange={(e) => setPXE({ ...pxe, kernel_args: e.target.value })}
                placeholder="e.g. mist_debug=1"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={pxe.use_background} onChange={(e) => setPXE({ ...pxe, use_background: e.target.checked })} />
              Render 1024x768 PNG Background
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={pxe.show_quick_image} onChange={(e) => setPXE({ ...pxe, show_quick_image: e.target.checked })} />
              Show Quick Image Deploy
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={pxe.show_capture} onChange={(e) => setPXE({ ...pxe, show_capture: e.target.checked })} />
              Show Capture Disk Submenu
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={pxe.show_multicast} onChange={(e) => setPXE({ ...pxe, show_multicast: e.target.checked })} />
              Show Active Multicast Join
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={pxe.show_diag} onChange={(e) => setPXE({ ...pxe, show_diag: e.target.checked })} />
              Show Hardware & NIC Diagnostics
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-indigo-500" />
              <span>{customBG ? "Custom PNG splash active" : "Using generated Mist PNG splash"}</span>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Upload PNG
                <input type="file" accept="image/png" className="hidden" onChange={handleUpload} />
              </label>
              {customBG && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.deletePXEBG();
                    setCustomBG(false);
                    setBgVersion((v) => v + 1);
                    onNotify("Reverted to generated splash screen");
                  }}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer">
            <Save className="w-4 h-4" /> Save PXE Menu
          </button>
        </form>

        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MonitorPlay className="w-4 h-4 text-sky-500" /> Boot Console Visual Preview
            </div>
            <div
              className="relative rounded-xl overflow-hidden border border-slate-800 aspect-[4/3] bg-slate-950 p-6 font-mono text-xs text-slate-200 flex flex-col justify-between bg-cover bg-center"
              style={pxe.use_background ? { backgroundImage: `url('/api/v1/ipxe/bg.png?v=${bgVersion}')` } : undefined}
            >
              <div className="space-y-1.5 bg-slate-950/75 p-4 rounded-lg border border-indigo-500/30 backdrop-blur-xs">
                <div className="text-center font-bold text-sky-400 text-sm mb-2">{pxe.menu_title}</div>
                <div className="text-slate-400 text-[11px] border-b border-slate-800 pb-1.5 mb-2">
                  Host: Workstation | Lab: Lab 101 | MAC: aa:bb:cc:dd:ee:ff
                </div>
                <div className="bg-indigo-600/80 text-white px-2 py-0.5 rounded">Boot from Local Hard Drive</div>
                <div className="px-2">Quick Host Registration (Auto)</div>
                <div className="px-2">Full Host Registration & Lab Assignment</div>
                {pxe.show_quick_image && <div className="px-2">Quick Image Deploy (Unicast) --&gt; {pxe.deploy_pin ? "🔒" : ""}</div>}
                {pxe.show_capture && <div className="px-2">Capture Disk to Image --&gt; {pxe.deploy_pin ? "🔒" : ""}</div>}
                {pxe.show_multicast && <div className="px-2">Join Active Multicast Session --&gt;</div>}
                {pxe.show_diag && <div className="px-2">Hardware & Dual-NIC Diagnostics</div>}
              </div>
              <div className="text-[11px] text-slate-400 text-center">
                Auto-booting "{pxe.default_item}" in {pxe.timeout_sec}s...
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Code2 className="w-4 h-4 text-emerald-500" /> Generated `#!ipxe` Script
            </div>
            <pre className="rounded-xl bg-slate-950 text-emerald-300 p-3 text-[11px] font-mono overflow-x-auto max-h-56">
              {preview}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
