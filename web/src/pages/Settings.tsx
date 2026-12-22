import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { ConfigGroup, ConfigGroups, ConfigPanel } from "../components/ConfigPanels";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { NetInterfaceInfo, NotifyFn, ReleaseInfo, SettingsResponse, User } from "../types";

interface ServerProps {
  data: SettingsResponse;
  interfaces: NetInterfaceInfo[];
  onNotify: NotifyFn;
  onRefresh: () => void;
}

export function ServerSettings({ data, interfaces, onNotify, onRefresh }: ServerProps) {
  const [saving, setSaving] = useState(false);
  const [values, setValues] = useState(() => ({
    public_url: data.public_url,
    max_active_tasks: data.settings.max_active_tasks || "100",
    mcast_interface: data.multicast_defaults.interface,
    mcast_min_receivers: String(data.multicast_defaults.min_receivers),
    mcast_max_wait_sec: String(data.multicast_defaults.max_wait_sec),
    mcast_max_bitrate: data.multicast_defaults.max_bitrate,
    mcast_ttl: String(data.multicast_defaults.ttl),
  }));

  const field = (name: keyof typeof values) => ({
    value: values[name],
    name,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues({ ...values, [name]: event.target.value }),
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateSettings(values);
      onNotify(tr("Settings saved"));
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Failed to save settings"), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="cfg-stack" onSubmit={save}>
      <ConfigGroups title="Mist Settings">
        <ConfigGroup title="General settings" initial>
          <label>{tr("Server Public URL")}<input type="url" required {...field("public_url")} /></label>
          <label>{tr("Maximum active unicast and capture jobs")}
            <input type="number" min={1} max={1000} required {...field("max_active_tasks")} />
          </label>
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
          <label>{tr("Default Bitrate Limit")}<input placeholder={tr("e.g. 900m or empty")} {...field("mcast_max_bitrate")} /></label>
          <label>{tr("Min Receivers")}<input type="number" min={1} required {...field("mcast_min_receivers")} /></label>
          <label>{tr("Max Wait (s)")}<input type="number" min={10} required {...field("mcast_max_wait_sec")} /></label>
          <label>{tr("Default TTL")}<input type="number" min={1} max={64} required {...field("mcast_ttl")} /></label>
        </ConfigGroup>
      </ConfigGroups>
      <div className="cfg-actions">
        <button type="submit" className="primary" disabled={saving}><Save size={16} />{tr("Save Settings")}</button>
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
