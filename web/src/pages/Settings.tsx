import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { Download, Upload, KeyRound, Plus, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { ConfigGroup, ConfigGroups, ConfigPanel } from "../components/ConfigPanels";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { NetInterfaceInfo, NotifyFn, ReleaseInfo, SettingsResponse, User } from "../types";

import { exportSettings, fields, importSettings, portableFields, serverValues, type Field, type PortableSettings } from "../utils/serverSettings";

interface ServerProps {
  data: SettingsResponse;
  interfaces: NetInterfaceInfo[];
  onNotify: NotifyFn;
  onRefresh: () => void;
}

export function ServerSettings({ data, interfaces, onNotify, onRefresh }: ServerProps) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(() => serverValues(data));
  const [values, setValues] = useState(saved);
  const [incoming, setIncoming] = useState<PortableSettings | null>(null);
  const changes = incoming ? fields.filter((key) => incoming[key] !== values[key]) : [];

  const field = (name: keyof typeof values) => ({
    value: values[name],
    name,
    disabled: saving,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues({ ...values, [name]: event.target.value }),
  });
  const number = (key: Field, min: number, max: number) => (
    <label>{tr(portableFields[key])}
      <input type="number" min={min} max={max} required {...field(key)} />
    </label>
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving || incoming) return;
    const keys = Object.keys(values) as (keyof typeof values)[];
    const changed = keys.filter((key) => values[key] !== saved[key]);
    if (!changed.length) {
      onNotify(tr("No changes to save."), "info");
      return;
    }
    setSaving(true);
    try {
      await api.updateSettings(Object.fromEntries(changed.map((key) => [key, values[key]])));
      setSaved(values);
      onNotify(tr("Settings saved"));
      onRefresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : tr("Failed to save settings");
      const key = message.match(/^Invalid setting: (\w+)$/)?.[1];
      if (key && Object.hasOwn(values, key)) {
        const input = document.querySelector<HTMLElement>('.cfg-fields [name="' + key + '"]');
        const panel = input?.closest("details");
        if (panel) panel.open = true;
        requestAnimationFrame(() => input?.focus());
        const label = key === "mcast_interface" ? "Default Multicast Interface" : portableFields[key as Field];
        onNotify(tr("Check the value of {0}.", tr(label)), "error");
      } else {
        onNotify(message, "error");
      }
    } finally {
      setSaving(false);
    }
  }

  async function readBackup(file: File) {
    setIncoming(null);
    try {
      if (file.size > 16384) throw new Error();
      const next = importSettings(await file.text());
      if (fields.every((key) => next[key] === values[key])) {
        onNotify(tr("No differences from the form."), "info");
      } else {
        setIncoming(next);
      }
    } catch {
      onNotify(tr("Invalid Mist settings file."), "error");
    }
  }

  return (
    <form className="cfg-stack" onSubmit={save}>
      <ConfigGroups title="Mist Settings">
        <ConfigGroup title="General settings" initial>
          <label>{tr("Server Public URL")}<input type="url" required {...field("public_url")} /></label>
          {number("max_active_tasks", 1, 1000)}
        </ConfigGroup>
        <ConfigGroup title="Registration and inventory">
          <label>{tr(portableFields.registration_mode)}
            <select {...field("registration_mode")}>
              <option value="all">{tr("Allow new and known computers")}</option>
              <option value="known">{tr("Only refresh known computers")}</option>
              <option value="disabled">{tr("Disable PXE registration")}</option>
            </select>
          </label>
          <label>{tr(portableFields.host_prefix)}
            <input required maxLength={9} pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{0,8}" {...field("host_prefix")} />
          </label>
          <p className="cfg-message">{tr("Quick registration adds the last six MAC digits, e.g. {0}. Existing names stay unchanged.", values.host_prefix + "114455")}</p>
        </ConfigGroup>
        <ConfigGroup title="UEFI boot">
          <label>{tr(portableFields.dual_boot)}
            <select {...field("dual_boot")}>
              <option value="windows">Windows 11</option>
              <option value="ubuntu">Ubuntu Desktop</option>
            </select>
          </label>
          <p className="cfg-message">{tr("Applies when both loaders were detected. An explicit choice in the computer editor takes priority.")}</p>
        </ConfigGroup>
        <ConfigGroup title="Capture and compression">
          <label>{tr(portableFields.image_os)}
            <select {...field("image_os")}>
              <option value="windows">Windows</option>
              <option value="linux">Linux</option>
              <option value="other">{tr("Other")}</option>
            </select>
          </label>
          <label>{tr(portableFields.image_layout)}
            <select {...field("image_layout")}>
              <option value="gpt">GPT (UEFI)</option>
              <option value="mbr">MBR (Legacy BIOS)</option>
            </select>
          </label>
          {number("image_zstd", 1, 19)}
          <p className="cfg-message">{tr("Defaults for new images only. Level 1 favors speed, 3 is the standard, higher levels use more CPU.")}</p>
        </ConfigGroup>
        <ConfigGroup title="Wake-on-LAN">
          <label>{tr(portableFields.wol_broadcast)}<input required {...field("wol_broadcast")} /></label>
          <p className="cfg-message">{tr("IPv4 broadcast address for wake packets on UDP port 9. Use 255.255.255.255 for local broadcast.")}</p>
        </ConfigGroup>
        <ConfigGroup title="Multicast settings">
          <label>{tr("Default Multicast Interface")}
            <select {...field("mcast_interface")}>
              <option value="">{tr("Auto")}</option>
              {values.mcast_interface && !interfaces.some((i) => i.name === values.mcast_interface) && (
                <option value={values.mcast_interface}>{values.mcast_interface}</option>
              )}
              {interfaces.map((i) => <option key={i.name} value={i.name}>{i.name}</option>)}
            </select>
          </label>
          <label>{tr(portableFields.mcast_addr)}<input required placeholder="239.10.10.10" {...field("mcast_addr")} /></label>
          <label>{tr(portableFields.mcast_max_bitrate)}<input placeholder={tr("e.g. 900m or empty")} {...field("mcast_max_bitrate")} /></label>
          <label>{tr(portableFields.mcast_group_start)}
            <select {...field("mcast_group_start")}>
              <option value="all">{tr("Require all selected computers")}</option>
              <option value="minimum">{tr("Start with the configured minimum")}</option>
            </select>
          </label>
          {number("mcast_min_receivers", 1, 4096)}
          {number("mcast_max_wait_sec", 10, 3600)}
          {number("mcast_ttl", 1, 255)}
          <p className="cfg-message">{tr("Use 239.x.x.x and a rate like 900m. Review the minimum client count when starting a session from Computers.")}</p>
        </ConfigGroup>
        <ConfigGroup title="Sign-in security">
          {number("session_hours", 1, 168)}
          <p className="cfg-message">{tr("Applies on the next sign-in. Existing sessions keep their expiration time.")}</p>
        </ConfigGroup>
        <ConfigGroup title="Import and export">
          <p className="cfg-message">{tr("Export saved Mist Settings only. The server URL, network interface, PXE menu, passwords, accounts and images are excluded. Check the broadcast and multicast addresses before saving.")}</p>
          <div className="cfg-actions">
            <a className="secondary" download="mist-settings.json"
              href={"data:application/json;charset=utf-8," + encodeURIComponent(exportSettings(serverValues(data)))}>
              <Download size={15} />{tr("Export JSON")}
            </a>
            <label className="secondary cursor-pointer">
              <Upload size={15} />{tr("Import JSON")}
              <input type="file" accept=".json,application/json" className="sr-only" disabled={saving} onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readBackup(file);
                e.target.value = "";
              }} />
            </label>
          </div>
          {incoming && <>
            <table>
              <thead><tr><th>{tr("Setting")}</th><th>{tr("Form")}</th><th>{tr("File")}</th></tr></thead>
              <tbody>{changes.map((key) => <tr key={key}>
                <td>{tr(portableFields[key])}</td><td>{values[key] || "—"}</td><td>{incoming[key] || "—"}</td>
              </tr>)}</tbody>
            </table>
            <div className="cfg-actions">
              <button type="button" className="secondary" onClick={() => setIncoming(null)}>{tr("Cancel")}</button>
              <button type="button" className="primary" onClick={() => {
                setValues({ ...values, ...incoming });
                setIncoming(null);
                onNotify(tr("Imported into the form. Review and save the settings."), "info");
              }}>{tr("Load into form")}</button>
            </div>
          </>}
        </ConfigGroup>
      </ConfigGroups>
      <div className="cfg-actions">
        <button type="submit" className="primary" disabled={saving || !!incoming}><Save size={16} />{tr("Save Settings")}</button>
      </div>
    </form>
  );
}

export function Accounts({ username, onNotify }: { username: string; onNotify: NotifyFn }) {
  const [users, setUsers] = useState<User[]>([]);
  const [userModal, setUserModal] = useState(false);
  const [role, setRole] = useState("admin");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [pwUser, setPwUser] = useState<User | null>(null);
  const [pwVal, setPwVal] = useState("");
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<User | null>(null);

  const [loading, setLoading] = useState(true);
  async function loadUsers() {
    try {
      setUsers((await api.listUsers()) ?? []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Could not load accounts."), "error");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void loadUsers(); }, []);

  return (
    <div className="cfg-stack">
      <ConfigPanel title="Administrator Accounts">
        <table>
          <thead><tr><th>{tr("Username")}</th><th>{tr("Role")}</th><th>{tr("Actions")}</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.username}</td>
                <td>{tr(u.role)}</td>
                <td>
                  <div className="flex items-center gap-1">
                    <button className="tool" title={tr("Change password")}
                      onClick={() => {setPwUser(u); setPwVal("");}}>
                      <KeyRound />
                    </button>
                    {u.username !== username && (
                      <button className="tool" title={tr("Delete User {0}", u.username)}
                        onClick={() => setConfirmDeleteUser(u)}>
                        <Trash2 />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <p className="cfg-message">{tr("Reading server status…")}</p>}
        <div className="cfg-actions">
          <button className="primary" onClick={() => {
            setNewUsername("");
            setNewPassword("");
            setRole("admin");
            setUserModal(true);
          }}><Plus size={16} />{tr("Add User")}</button>
        </div>
      </ConfigPanel>
      <Modal title={tr("Create Account")} open={userModal} onClose={() => setUserModal(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.createUser(newUsername, newPassword, role);
              onNotify(tr('User "{0}" created', newUsername));
              setUserModal(false);
              void loadUsers();
            } catch (err) {
              onNotify(err instanceof Error ? err.message : tr("Failed to create user"), "error");
            }
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Role")}</label>
            <select
              className="field mb-2"
              value={role}
              aria-label={tr("Role")}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="admin">{tr("Administrator")}</option>
              <option value="viewer">{tr("Read only")}</option>
            </select>
            <label htmlFor="account-name" className="block text-xs font-medium mb-1">{tr("Username")}</label>
            <input
              id="account-name"
              required
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Password (8–72 bytes)")}</label>
            <input
              required
              minLength={8}
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUserModal(false)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Create")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        title={tr("Reset Password — {0}", pwUser?.username ?? "")}
        open={!!pwUser}
        onClose={() => setPwUser(null)}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!pwUser) return;
            try {
              await api.changeUserPassword(pwUser.id, pwVal);
              onNotify(tr("Password updated for {0}", pwUser.username));
              setPwUser(null);
            } catch (err) {
              onNotify(err instanceof Error ? err.message : tr("Failed to update password"), "error");
            }
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-medium mb-1">{tr("New Password (8–72 bytes)")}</label>
            <input
              required
              minLength={8}
              type="password"
              value={pwVal}
              onChange={(e) => setPwVal(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPwUser(null)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Update")}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmDeleteUser}
        title={tr("Delete User {0}", confirmDeleteUser?.username ?? "")}
        message={tr("Remove this user account?")}
        onCancel={() => setConfirmDeleteUser(null)}
        onConfirm={async () => {
          if (!confirmDeleteUser) return;
          try {
            await api.deleteUser(confirmDeleteUser.id);
            onNotify(tr('Deleted user "{0}"', confirmDeleteUser.username));
            void loadUsers();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : tr("Failed to delete user"), "error");
          } finally {
            setConfirmDeleteUser(null);
          }
        }}
      />
    </div>
  );
}

interface UpdateProps {
  version: string;
  repo?: string;
  onNotify: NotifyFn;
}

export function Updates({ version, repo, onNotify }: UpdateProps) {
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [applying, setApplying] = useState(false);
  const [stage, setStage] = useState("");
  useEffect(() => {
    if (!applying) return;
    const id = window.setInterval(() => {
      api
        .updateProgress()
        .then((v) => setStage(v.stage))
        .catch(() => setStage(tr("Waiting for service")));
    }, 1000);
    return () => window.clearInterval(id);
  }, [applying]);
  const [confirmUpdate, setConfirmUpdate] = useState(false);

  const checkUpdates = async () => {
    setChecking(true);
    try {
      setRelease(await api.checkUpdates());
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Update check failed"), "error");
    } finally {
      setChecking(false);
    }
  };

  const applyUpdate = async () => {
    setConfirmUpdate(false);
    setStage(tr("Checking release"));
    setApplying(true);
    try {
      const info = await api.applyUpdate();
      setRelease(info);
      onNotify(
        tr("Installed {0}. Restart requested. Check the version after reconnecting.", info.latest_version),
        "info",
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Update failed"), "error");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="cfg-stack">
      <ConfigPanel title="Software Updates">
        <dl className="cfg-info">
          <div><dt>{tr("Current Version")}</dt><dd><code>{version}</code></dd></div>
          <div><dt>GitHub Releases</dt><dd>{repo || "nekusek/mist-project"}</dd></div>
          {release && <div><dt>{tr("Latest Release")}</dt><dd>{release.latest_version}</dd></div>}
        </dl>
        <div className="cfg-actions">
          <button className="secondary" onClick={checkUpdates} disabled={checking || applying}>
            <RefreshCw size={15} className={checking ? "motion-safe:animate-spin" : ""} />{tr("Check Updates")}
          </button>
        </div>
        {release?.release_notes && (
          <details className="cfg-message">
            <summary>{tr("Release notes")}</summary>
            <p className="whitespace-pre-wrap mt-2">{release.release_notes}</p>
          </details>
        )}
        {release && (release.update_available ? (
          <div className="cfg-actions">
            <button onClick={() => setConfirmUpdate(true)} disabled={applying || checking} className="primary">
              <Sparkles size={16} />{applying ? stage : tr("Update to {0}", release.latest_version)}
            </button>
          </div>
        ) : (
          <p className="cfg-message">{tr(release.current_version === "dev"
            ? "Development build. Automatic installation is disabled." : "No newer release available.")}</p>
        ))}
      </ConfigPanel>
      <ConfirmModal
        open={confirmUpdate}
        title={tr("Install Update {0}", release?.latest_version ?? "")}
        message={tr(
          "Download the verified binary from GitHub Releases and restart mist-server? Captured images and database remain untouched.",
        )}
        confirmLabel={tr("Update & Restart")}
        danger={false}
        onCancel={() => setConfirmUpdate(false)}
        onConfirm={applyUpdate}
      />
    </div>
  );
}
