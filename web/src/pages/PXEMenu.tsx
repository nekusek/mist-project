import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { Code2, Image as ImageIcon, MonitorPlay, Save, Trash2, Upload } from "lucide-react";
import { api } from "../api/client";
import type { NotifyFn, PXESettings, DiskImage } from "../types";

interface Props {
  onNotify: NotifyFn;
  images: DiskImage[];
}

export function PXEMenu({ onNotify, images }: Props) {
  const [pxe, setPXE] = useState<PXESettings>({
    extended: false,
    menu_title: "Mist Project Boot Console",
    timeout_sec: 5,
    default_item: "local",
    theme: "midnight",
    deploy_pin: "",
    kernel_args: "",
    show_quick_image: true,
    show_capture: false,
    show_multicast: true,
    show_diag: true,
    use_background: true,
  });
  const [nextPassword, setNextPassword] = useState("");
  const [loaded, setLoaded] = useState(false);
  const hasPassword = Boolean(pxe.deploy_pin || nextPassword);
  const labels: Record<string, string> = {
    local: "Boot from local disk",
    menu_deploy: "Deploy image",
    quickreg: "Quick host registration",
    fullreg: "Full host registration",
    inventory: "Update hardware inventory",
    menu_capture: "Capture image",
    menu_multicast: "Join multicast session",
    diag: "Hardware diagnostics",
    netinfo: "Network diagnostics",
    disk: "Disk information",
    shell: "Troubleshooting shell",
    reboot: "Reboot",
    poweroff: "Power off",
  };
  const captured = images.filter((i) => i.is_enabled && i.captured_at).length;
  const deployHint = !pxe.show_quick_image
    ? tr("Hidden in the boot menu.")
    : !hasPassword
      ? tr("Set a separate PXE password to allow deployment.")
      : !captured
        ? tr("Capture and enable an image first.")
        : tr("Password required before image selection.");
  const allItems = pxe.order ? pxe.order.split(",") : Object.keys(labels);
  // Keep the relative positions of hidden items when rearranging the compact menu.
  const order = allItems.filter((id) => {
    if (id === "local" || id === "quickreg") return true;
    if (id === "menu_deploy") return pxe.show_quick_image;
    if (id === "menu_capture") return pxe.show_capture;
    if (!pxe.extended) return false;
    if (id === "diag") return pxe.show_diag;
    if (id === "menu_multicast") return pxe.show_multicast && hasPassword;
    return true;
  });
  const defaultItem = pxe.extended ? pxe.default_item : "local";
  const move = (i: number, offset: number) => {
    const next = [...allItems];
    const a = next.indexOf(order[i]),
      b = next.indexOf(order[i + offset]);
    [next[a], next[b]] = [next[b], next[a]];
    setPXE({ ...pxe, order: next.join(",") });
  };
  const [customBG, setCustomBG] = useState(false);
  const [preview, setPreview] = useState("");
  const [bgVersion, setBgVersion] = useState(1);

  const load = async () => {
    const [res, prev] = await Promise.all([api.pxeSettings(), api.pxePreview()]);
    setPXE(res.pxe);
    setLoaded(true);
    setCustomBG(res.custom_background);
    setPreview(prev.script);
  };

  useEffect(() => {
    void load().catch(() => onNotify(tr("Could not load PXE settings"), "error"));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = await api.updatePXESettings({ ...pxe, deploy_pin: nextPassword || pxe.deploy_pin });
      setPXE(saved);
      setNextPassword("");
      const prev = await api.pxePreview();
      setPreview(prev.script);
      setBgVersion((v) => v + 1);
      onNotify(tr("PXE Boot Menu configuration saved"));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Failed to save PXE settings"), "error");
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await api.uploadPXEBG(file);
      setCustomBG(true);
      setBgVersion((v) => v + 1);
      onNotify(tr("Custom PXE PNG background uploaded"));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("PNG upload failed"), "error");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">{tr("PXE Menu")}</h2>
        <p className="text-xs text-slate-500">
          {tr("Change boot options here. Use the arrows in the preview to reorder items.")}
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <form
          onSubmit={save}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xs"
        >
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Menu Header Title")}</label>
            <input
              value={pxe.menu_title}
              onChange={(e) => setPXE({ ...pxe, menu_title: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Timeout (sec)")}</label>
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
              <label className="block text-xs font-medium mb-1">{tr("Default Action")}</label>
              <select
                disabled={!pxe.extended}
                value={defaultItem}
                onChange={(e) => setPXE({ ...pxe, default_item: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="local">{tr("Local Disk")}</option>
                <option value="quickreg">{tr("Quick Register")}</option>
                <option value="fullreg">{tr("Full Register")}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Splash Theme")}</label>
              <select
                value={pxe.theme}
                onChange={(e) => setPXE({ ...pxe, theme: e.target.value })}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="midnight">{tr("Midnight Indigo")}</option>
                <option value="ocean">{tr("Ocean Cyan")}</option>
                <option value="emerald">{tr("Emerald Matrix")}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pxe-password" className="block text-xs font-medium mb-1">
                {tr("PXE password (10–72 characters)")}
              </label>
              <input
                id="pxe-password"
                value={nextPassword}
                onChange={(e) => setNextPassword(e.target.value)}
                type="password"
                autoComplete="new-password"
                minLength={10}
                maxLength={72}
                pattern="[!-~]{10,72}"
                placeholder={
                  pxe.deploy_pin === "********" ? tr("Password saved") : tr("Separate PXE password")
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Extra Kernel Args")}</label>
              <input
                value={pxe.kernel_args}
                onChange={(e) => setPXE({ ...pxe, kernel_args: e.target.value })}
                placeholder={tr("e.g. console=tty0")}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <p className="deploy-hint">
            <b>{tr("Deploy image")}</b> {deployHint}
            <br />
            {tr(
              "Use the US keyboard layout without spaces. Use a separate password on an isolated network. HTTP is unencrypted.",
            )}
          </p>
          {pxe.deploy_pin === "********" && !nextPassword && (
            <button
              type="button"
              className="text-xs text-rose-600"
              onClick={() => setPXE({ ...pxe, deploy_pin: "" })}
            >
              {tr("Disable manual imaging on save")}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pxe.extended}
                onChange={(e) => setPXE({ ...pxe, extended: e.target.checked })}
              />
              {tr("Extended menu")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pxe.use_background}
                onChange={(e) => setPXE({ ...pxe, use_background: e.target.checked })}
              />{" "}
              {tr("Render 1024x768 PNG Background")}{" "}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pxe.show_quick_image}
                onChange={(e) => setPXE({ ...pxe, show_quick_image: e.target.checked })}
              />{" "}
              {tr("Show Deploy image")}{" "}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={pxe.show_capture}
                onChange={(e) => setPXE({ ...pxe, show_capture: e.target.checked })}
              />{" "}
              {tr("Show Capture Disk Submenu")}{" "}
            </label>
            {pxe.extended && (
              <>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={pxe.show_multicast}
                    onChange={(e) => setPXE({ ...pxe, show_multicast: e.target.checked })}
                  />{" "}
                  {tr("Show Active Multicast Join")}{" "}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={pxe.show_diag}
                    onChange={(e) => setPXE({ ...pxe, show_diag: e.target.checked })}
                  />{" "}
                  {tr("Show Hardware & NIC Diagnostics")}{" "}
                </label>
              </>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-indigo-500" />
              <span>{customBG ? tr("Custom PNG splash active") : tr("Using generated Mist PNG splash")}</span>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> {tr("Upload PNG")}{" "}
                <input type="file" accept="image/png" className="hidden" onChange={handleUpload} />
              </label>
              {customBG && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.deletePXEBG();
                    setCustomBG(false);
                    setBgVersion((v) => v + 1);
                    onNotify(tr("Reverted to generated splash screen"));
                  }}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={!loaded}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Save className="w-4 h-4" /> {tr("Save PXE Menu")}{" "}
          </button>
        </form>

        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <MonitorPlay className="w-4 h-4 text-sky-500" /> {tr("Boot menu preview")}{" "}
            </div>
            <div
              className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 px-[9%] pt-[11%] pb-3 font-mono text-xs text-slate-200 flex flex-col justify-between bg-top bg-no-repeat bg-[length:100%_auto] min-h-64"
              style={
                pxe.use_background
                  ? { backgroundImage: `url('/api/v1/ipxe/bg.png?v=${bgVersion}')` }
                  : undefined
              }
            >
              <div className="space-y-1.5 bg-[#0f172a] px-3 py-5 min-h-44">
                <div className="text-center font-bold text-sky-400 text-sm mb-2">{pxe.menu_title}</div>
                {order.map((id, i) => {
                  return (
                    <div
                      key={id}
                      className={`px-2 py-0.5 flex items-center gap-2 rounded ${id === defaultItem ? "bg-indigo-600" : ""}`}
                    >
                      <span className="mr-auto">
                        {id === "local" ? <><span className="block">Boot Windows 11</span><span className="block">Boot Ubuntu Desktop</span></> : labels[id]}
                      </span>
                      <button
                        type="button"
                        disabled={!i}
                        aria-label={tr("Move up ") + labels[id]}
                        onClick={() => move(i, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={i === order.length - 1}
                        aria-label={tr("Move down ") + labels[id]}
                        onClick={() => move(i, 1)}
                      >
                        ↓
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="text-[11px] text-slate-400 text-center">
                {" "}
                {tr('Auto-booting "')}
                {defaultItem === "local" ? tr("Computer default") : labels[defaultItem]}
                {tr('" in')} {pxe.timeout_sec}
                {tr("s...")}{" "}
              </div>
            </div>
          </div>

          {!pxe.extended && (
            <p className="text-xs text-slate-500">
              {tr(
                "Dual-boot UEFI preview. The available systems and the default depend on each computer. Move both boot entries together.",
              )}
            </p>
          )}
          <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
            <summary className="flex items-center gap-2 text-sm font-semibold">
              <Code2 className="w-4 h-4 text-emerald-500" /> {tr("Saved iPXE script")}{" "}
            </summary>
            <pre className="rounded-xl bg-slate-950 text-emerald-300 p-3 text-[11px] font-mono overflow-x-auto max-h-56">
              {preview}
            </pre>
          </details>
        </div>
      </div>
    </div>
  );
}
