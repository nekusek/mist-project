import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { Image as ImageIcon, Save, Trash2, Upload } from "lucide-react";
import { ConfigGroup, ConfigGroups, ConfigPanel } from "../components/ConfigPanels";
import { api } from "../api/client";
import type { NotifyFn, PXESettings, DiskImage } from "../types";

interface Props {
  onNotify: NotifyFn;
  images: DiskImage[];
  admin: boolean;
  registration?: string;
  dualBoot?: string;
}

export function PXEMenu({ onNotify, images, admin, registration, dualBoot }: Props) {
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
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [saving, setSaving] = useState(false);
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
  const disabled = registration === "disabled";
  const allItems = pxe.order ? pxe.order.split(",") : Object.keys(labels);
  // Keep the relative positions of hidden items when rearranging the compact menu.
  const order = allItems.filter((id) => {
    if (disabled && ["quickreg", "fullreg", "inventory"].includes(id)) return false;
    if (id === "local" || id === "quickreg") return true;
    if (id === "menu_deploy") return pxe.show_quick_image;
    if (id === "menu_capture") return pxe.show_capture;
    if (!pxe.extended) return false;
    if (id === "diag") return pxe.show_diag;
    if (id === "menu_multicast") return pxe.show_multicast && hasPassword;
    return true;
  });
  const defaultItem = pxe.extended && !disabled ? pxe.default_item : "local";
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

  async function loadPreview() {
    try {
      setPreview((await api.pxePreview()).script);
    } catch {
      setPreview("");
    }
  }

  async function load() {
    setState("loading");
    try {
      const res = await api.pxeSettings();
      setPXE(res.pxe);
      setCustomBG(res.custom_background);
      setState("ready");
    } catch {
      setState("error");
    }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (state === "ready") void loadPreview();
  }, [registration, dualBoot, state]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admin || saving || state !== "ready") return;
    setSaving(true);
    try {
      const saved = await api.updatePXESettings({ ...pxe, deploy_pin: nextPassword || pxe.deploy_pin });
      setPXE(saved);
      setNextPassword("");
      setBgVersion((v) => v + 1);
      onNotify(tr("PXE Boot Menu configuration saved"));
      void loadPreview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Failed to save PXE settings"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !admin) return;
    e.target.value = "";
    try {
      await api.uploadPXEBG(file);
      setCustomBG(true);
      setBgVersion((v) => v + 1);
      onNotify(tr("Custom PXE PNG background uploaded"));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("PNG upload failed"), "error");
    }
  };

  async function resetBackground() {
    try {
      await api.deletePXEBG();
      setCustomBG(false);
      setBgVersion((v) => v + 1);
      onNotify(tr("Reverted to generated splash screen"));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Action failed"), "error");
    }
  }

  if (state === "loading") return <p className="cfg-message">{tr("Reading server status…")}</p>;
  if (state === "error") return (
    <div className="cfg-message" role="alert">
      {tr("Could not load PXE settings")}
      <button className="secondary mt-3" onClick={load}>{tr("Retry")}</button>
    </div>
  );

  const options = [
    ["show_quick_image", "Show Deploy image"],
    ["show_capture", "Show Capture Disk Submenu"],
    ["extended", "Extended menu"],
    ["show_multicast", "Show Active Multicast Join"],
    ["show_diag", "Show Hardware & NIC Diagnostics"],
  ] as const;

  return (
    <div className="cfg-stack">
      <form className="cfg-pxe" onSubmit={save}>
        <div className="cfg-stack">
          <ConfigGroups title="PXE menu">
            <ConfigGroup title="Boot settings" initial>
              <fieldset disabled={!admin || saving}>
                <label>{tr("Menu Header Title")}
                  <input value={pxe.menu_title} maxLength={80}
                    onChange={(e) => setPXE({ ...pxe, menu_title: e.target.value })} />
                </label>
                <label>{tr("Timeout (sec)")}
                  <input type="number" min={1} max={600} required value={pxe.timeout_sec || ""}
                    onChange={(e) => setPXE({ ...pxe, timeout_sec: Number(e.target.value) })} />
                </label>
                <label>{tr("Default Action")}
                  <select disabled={!pxe.extended || disabled} value={defaultItem}
                    onChange={(e) => setPXE({ ...pxe, default_item: e.target.value })}>
                    <option value="local">{tr("Local Disk")}</option>
                    <option value="quickreg">{tr("Quick Register")}</option>
                    <option value="fullreg">{tr("Full Register")}</option>
                  </select>
                </label>
                <label>{tr("Extra Kernel Args")}
                  <input value={pxe.kernel_args} maxLength={512} placeholder={tr("e.g. console=tty0")}
                    onChange={(e) => setPXE({ ...pxe, kernel_args: e.target.value })} />
                </label>
              </fieldset>
            </ConfigGroup>
            <ConfigGroup title="Menu entries" initial>
              {registration && registration !== "all" && (
                <p className="cfg-message">{tr(disabled ? "PXE registration is disabled in Mist Settings." : "Registration is available only on known computers.")}</p>
              )}
              <fieldset disabled={!admin || saving}>
                {options.map(([key, label]) => {
                  if (!pxe.extended && (key === "show_multicast" || key === "show_diag")) return null;
                  return (
                    <label className="cfg-check" key={key}>
                      <input type="checkbox" checked={pxe[key]}
                        onChange={(e) => setPXE({ ...pxe, [key]: e.target.checked })} />
                      {tr(label)}
                    </label>
                  );
                })}
              </fieldset>
            </ConfigGroup>
            <ConfigGroup title="PXE password" initial={!hasPassword}>
              <fieldset disabled={!admin || saving}>
                <label>{tr("PXE password (10–72 characters)")}
                  <input id="pxe-password" type="password" autoComplete="new-password" value={nextPassword}
                    onChange={(e) => setNextPassword(e.target.value)} minLength={10} maxLength={72}
                    pattern="[!-~]{10,72}" placeholder={tr(pxe.deploy_pin ? "Password saved" : "Separate PXE password")} />
                </label>
                <p className="cfg-message">
                  {deployHint} {tr("Use the US keyboard layout without spaces. Use a separate password on an isolated network. HTTP is unencrypted.")}
                </p>
                {admin && pxe.deploy_pin === "********" && !nextPassword && (
                  <button type="button" className="text-xs text-rose-600 dark:text-rose-300 mx-4 mb-3"
                    onClick={() => setPXE({ ...pxe, deploy_pin: "" })}>
                    {tr("Disable manual imaging on save")}
                  </button>
                )}
              </fieldset>
            </ConfigGroup>
            <ConfigGroup title="Appearance and background">
              <fieldset disabled={!admin || saving}>
                <label>{tr("Splash Theme")}
                  <select value={pxe.theme} onChange={(e) => setPXE({ ...pxe, theme: e.target.value })}>
                    <option value="midnight">{tr("Midnight Indigo")}</option>
                    <option value="ocean">{tr("Ocean Cyan")}</option>
                    <option value="emerald">{tr("Emerald Matrix")}</option>
                  </select>
                </label>
                <label className="cfg-check">
                  <input type="checkbox" checked={pxe.use_background}
                    onChange={(e) => setPXE({ ...pxe, use_background: e.target.checked })} />
                  {tr("Render 1024x768 PNG Background")}
                </label>
                <p className="cfg-message flex items-center gap-2">
                  <ImageIcon size={16} />{tr(customBG ? "Custom PNG splash active" : "Using generated Mist PNG splash")}
                </p>
                {admin && (
                  <div className="cfg-actions">
                    <label className="secondary cursor-pointer">
                      <Upload size={15} />{tr("Upload PNG")}
                      <input type="file" accept="image/png" className="sr-only" onChange={handleUpload} />
                    </label>
                    {customBG && <button type="button" className="secondary" title={tr("Restore default background")}
                      onClick={resetBackground}><Trash2 size={15} /></button>}
                  </div>
                )}
              </fieldset>
            </ConfigGroup>
          </ConfigGroups>
          <div className="cfg-actions">
            {admin ? <button className="primary" type="submit" disabled={saving}><Save size={16} />{tr("Save PXE Menu")}</button>
              : <span>{tr("Read only")}</span>}
          </div>
        </div>
        <div className="cfg-stack cfg-preview">
          <ConfigPanel title="Boot menu preview">
            <div className="cfg-screen" style={pxe.use_background
              ? { backgroundImage: `url('/api/v1/ipxe/bg.png?v=${bgVersion}')` } : undefined}>
              <div>
                <strong>{pxe.menu_title}</strong>
                {order.map((id, i) => (
                  <div key={id} className={id === defaultItem ? "selected" : ""}>
                    <span>{id === "local" ? <>Boot Windows 11<br />Boot Ubuntu Desktop</> : labels[id]}</span>
                    {admin && <>
                      <button type="button" disabled={saving || !i} aria-label={tr("Move up ") + labels[id]}
                        onClick={() => move(i, -1)}>↑</button>
                      <button type="button" disabled={saving || i === order.length - 1} aria-label={tr("Move down ") + labels[id]}
                        onClick={() => move(i, 1)}>↓</button>
                    </>}
                  </div>
                ))}
              </div>
              <small>{defaultItem === "local" ? tr("{0} by default", dualBoot === "ubuntu" ? "Ubuntu" : "Windows") : labels[defaultItem]} · {pxe.timeout_sec} s</small>
            </div>
            <p className="cfg-message">{admin && tr("Use the arrows to reorder entries.")} {tr("Dual-boot UEFI preview. The available systems and the default depend on each computer. Move both boot entries together.")}</p>
          </ConfigPanel>
        </div>
      </form>
      <ConfigGroup title="Saved iPXE script">
        {preview ? <pre className="cfg-script">{preview}</pre> :
          <button type="button" className="secondary m-3" onClick={loadPreview}>{tr("Retry")}</button>}
      </ConfigGroup>
    </div>
  );
}
