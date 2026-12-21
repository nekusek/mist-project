import { tr } from "../i18n";
import { useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Save, Sparkles, Trash2, Users } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { NetInterfaceInfo, NotifyFn, ReleaseInfo, SettingsResponse, User } from "../types";

interface Props {
  interfaces: NetInterfaceInfo[];
  onNotify: NotifyFn;
}

export function Settings({ interfaces, onNotify }: Props) {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [publicURL, setPublicURL] = useState("");
  const [mcastIface, setMcastIface] = useState("");
  const [minReceivers, setMinReceivers] = useState("1");
  const [maxWaitSec, setMaxWaitSec] = useState("120");
  const [maxBitrate, setMaxBitrate] = useState("");
  const [ttl, setTTL] = useState("1");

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

  const [users, setUsers] = useState<User[]>([]);
  const [userModal, setUserModal] = useState(false);
  const [role, setRole] = useState("admin");
  const [limit, setLimit] = useState("100");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [pwUser, setPwUser] = useState<User | null>(null);
  const [pwVal, setPwVal] = useState("");
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<User | null>(null);

  const loadAll = async () => {
    const [res, us] = await Promise.all([api.settings(), api.listUsers()]);
    setData(res);
    setLimit(res.settings.max_active_tasks || "100");
    setPublicURL(res.public_url);
    setMcastIface(res.multicast_defaults.interface);
    setMinReceivers(String(res.multicast_defaults.min_receivers));
    setMaxWaitSec(String(res.multicast_defaults.max_wait_sec));
    setMaxBitrate(res.multicast_defaults.max_bitrate);
    setTTL(String(res.multicast_defaults.ttl));
    setUsers(us ?? []);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.updateSettings({
        public_url: publicURL,
        max_active_tasks: limit,
        mcast_interface: mcastIface,
        mcast_min_receivers: minReceivers,
        mcast_max_wait_sec: maxWaitSec,
        mcast_max_bitrate: maxBitrate,
        mcast_ttl: ttl,
      });
      onNotify(tr("Settings saved"));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Failed to save settings"), "error");
    }
  };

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
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight">{tr("Settings, Users & Updates")}</h2>
        <p className="text-xs text-slate-500">
          {tr("Configure network defaults, administrator accounts, and GitHub Releases updates.")}
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <form
          onSubmit={save}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xs"
        >
          <h3 className="font-semibold text-base">{tr("Server & Multicast Defaults")}</h3>

          <div>
            <label className="block text-xs font-medium mb-1">{tr("Server Public URL")}</label>
            <input
              value={publicURL}
              onChange={(e) => setPublicURL(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Default Multicast Interface")}</label>
              <select
                value={mcastIface}
                onChange={(e) => setMcastIface(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              >
                <option value="">{tr("Auto")}</option>
                {interfaces.map((i) => (
                  <option key={i.name} value={i.name}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Default Bitrate Limit")}</label>
              <input
                value={maxBitrate}
                onChange={(e) => setMaxBitrate(e.target.value)}
                placeholder={tr("e.g. 900m or empty")}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Min Receivers")}</label>
              <input
                type="number"
                min={1}
                value={minReceivers}
                onChange={(e) => setMinReceivers(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Max Wait (s)")}</label>
              <input
                type="number"
                min={10}
                value={maxWaitSec}
                onChange={(e) => setMaxWaitSec(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Default TTL")}</label>
              <input
                type="number"
                min={1}
                max={64}
                value={ttl}
                onChange={(e) => setTTL(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="block text-xs">
            {tr("Maximum active unicast and capture jobs")}{" "}
            <input
              className="field mt-1"
              value={limit}
              type="number"
              min={1}
              max={1000}
              required
              onChange={(e) => setLimit(e.target.value)}
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
          >
            <Save className="w-4 h-4" /> {tr("Save Settings")}{" "}
          </button>
        </form>

        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-500" />
                <h3 className="font-semibold text-base">{tr("Administrator Accounts")}</h3>
              </div>
              <button
                onClick={() => {
                  setNewUsername("");
                  setNewPassword("");
                  setUserModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {tr("Add User")}{" "}
              </button>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-sm">{u.username}</span>
                    <span className="ml-2 px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-500 font-mono text-[10px] uppercase">
                      {tr(u.role)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setPwUser(u);
                        setPwVal("");
                      }}
                      className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                      title={tr("Change password")}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    {users.length > 1 && (
                      <button
                        onClick={() => setConfirmDeleteUser(u)}
                        className="p-1.5 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base">{tr("Software Updates")}</h3>
                <p className="text-xs text-slate-500">
                  GitHub Releases ({data?.github_repo ?? "nekusek/mist-project"}
                  {tr(") with SHA256 verification")}
                </p>
              </div>
              <button
                onClick={checkUpdates}
                disabled={checking}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? "motion-safe:animate-spin" : ""}`} />{" "}
                {tr("Check Updates")}{" "}
              </button>
            </div>

            {release ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">{tr("Current Version")}</span>
                  <span className="font-mono font-semibold">{release.current_version}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{tr("Latest Release")}</span>
                  <span className="font-mono font-semibold">{release.latest_version}</span>
                </div>
                {release.release_notes && (
                  <details>
                    <summary>{tr("Release notes")}</summary>
                    <p className="whitespace-pre-wrap mt-2">{release.release_notes}</p>
                  </details>
                )}
                {release.update_available ? (
                  <button
                    onClick={() => setConfirmUpdate(true)}
                    disabled={applying}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white py-2 text-sm font-medium cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    {applying ? stage : tr("Update to {0}", release.latest_version)}
                  </button>
                ) : (
                  <p className="text-emerald-600 dark:text-emerald-400">
                    {release.current_version === "dev"
                      ? tr("Development build. Automatic installation is disabled.")
                      : tr("No newer release available.")}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                {tr('Click "Check Updates" to query GitHub Releases for a newer version.')}
              </p>
            )}
          </div>
        </div>
      </div>

      <Modal title={tr("Create Account")} open={userModal} onClose={() => setUserModal(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.createUser(newUsername, newPassword, role);
              onNotify(tr('User "{0}" created', newUsername));
              setUserModal(false);
              void loadAll();
            } catch (err) {
              onNotify(err instanceof Error ? err.message : tr("Failed to create user"), "error");
            }
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Username")}</label>
            <select
              className="field mb-2"
              value={role}
              aria-label={tr("Role")}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="admin">{tr("Administrator")}</option>
              <option value="viewer">{tr("Read only")}</option>
            </select>
            <input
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
        message={tr("Remove this administrator account?")}
        onCancel={() => setConfirmDeleteUser(null)}
        onConfirm={async () => {
          if (!confirmDeleteUser) return;
          try {
            await api.deleteUser(confirmDeleteUser.id);
            onNotify(tr('Deleted user "{0}"', confirmDeleteUser.username));
            void loadAll();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : tr("Failed to delete user"), "error");
          } finally {
            setConfirmDeleteUser(null);
          }
        }}
      />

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
