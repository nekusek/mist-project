import { useEffect, useState } from "react";
import { RefreshCw, Save, Sparkles } from "lucide-react";
import { api } from "../api/client";
import type { NetInterfaceInfo, ReleaseInfo, SettingsResponse } from "../types";

interface Props {
  interfaces: NetInterfaceInfo[];
  onNotify: (msg: string) => void;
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

  useEffect(() => {
    api.settings().then((res) => {
      setData(res);
      setPublicURL(res.public_url);
      setMcastIface(res.multicast_defaults.interface);
      setMinReceivers(String(res.multicast_defaults.min_receivers));
      setMaxWaitSec(String(res.multicast_defaults.max_wait_sec));
      setMaxBitrate(res.multicast_defaults.max_bitrate);
      setTTL(String(res.multicast_defaults.ttl));
    });
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateSettings({
      public_url: publicURL,
      mcast_interface: mcastIface,
      mcast_min_receivers: minReceivers,
      mcast_max_wait_sec: maxWaitSec,
      mcast_max_bitrate: maxBitrate,
      mcast_ttl: ttl,
    });
    onNotify("Settings saved");
  };

  const checkUpdates = async () => {
    setChecking(true);
    try {
      const info = await api.checkUpdates();
      setRelease(info);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Update check failed");
    } finally {
      setChecking(false);
    }
  };

  const applyUpdate = async () => {
    if (!confirm("Download verified update and restart Mist Server?")) return;
    setApplying(true);
    try {
      const info = await api.applyUpdate();
      setRelease(info);
      onNotify(`Updated to ${info.latest_version}. Server restarting...`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Update failed");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form
        onSubmit={save}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
      >
        <h2 className="font-semibold text-base">Server & Multicast Defaults</h2>

        <div>
          <label className="block text-xs font-medium mb-1">Server Public URL</label>
          <input
            value={publicURL}
            onChange={(e) => setPublicURL(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Default Multicast Interface</label>
            <select
              value={mcastIface}
              onChange={(e) => setMcastIface(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            >
              <option value="">Auto</option>
              {interfaces.map((i) => (
                <option key={i.name} value={i.name}>{i.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Default Bitrate Limit</label>
            <input
              value={maxBitrate}
              onChange={(e) => setMaxBitrate(e.target.value)}
              placeholder="e.g. 900m or empty"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Min Receivers</label>
            <input
              type="number"
              min={1}
              value={minReceivers}
              onChange={(e) => setMinReceivers(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Max Wait (s)</label>
            <input
              type="number"
              min={10}
              value={maxWaitSec}
              onChange={(e) => setMaxWaitSec(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Default TTL</label>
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

        {data && (
          <div>
            <label className="block text-xs font-medium mb-1">PXE Agent Token (read-only)</label>
            <input
              readOnly
              value={data.agent_token}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-500"
            />
          </div>
        )}

        <button
          type="submit"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Save className="w-4 h-4" /> Save Settings
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-base">Software Updates</h2>
            <p className="text-xs text-slate-500">GitHub Releases ({data?.github_repo ?? "nekusek/mist-project"}) with SHA256 verification</p>
          </div>
          <button
            onClick={checkUpdates}
            disabled={checking}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 text-sm cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? "animate-spin" : ""}`} />
            Check Updates
          </button>
        </div>

        {release ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Current Version</span>
              <span className="font-mono font-medium">{release.current_version}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Latest Release</span>
              <span className="font-mono font-medium">{release.latest_version}</span>
            </div>
            {release.update_available ? (
              <button
                onClick={applyUpdate}
                disabled={applying}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white py-2 text-sm font-medium cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {applying ? "Installing & Restarting..." : `Update to ${release.latest_version}`}
              </button>
            ) : (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">You are running the latest version.</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-500">Click "Check Updates" to query GitHub Releases for a newer version.</p>
        )}
      </div>
    </div>
  );
}
