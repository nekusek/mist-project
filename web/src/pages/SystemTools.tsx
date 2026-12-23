import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../api/client";
import { AddStorage } from "../components/AddStorage";
import { ConfigPanel } from "../components/ConfigPanels";
import { tr } from "../i18n";
import type { DiskImage, NotifyFn, Task } from "../types";
import { formatBytes } from "../utils/format";

function useReport<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  async function refresh() {
    setState("loading");
    try {
      setData(await load());
      setState("ready");
    } catch {
      setState("error");
    }
  }
  useEffect(() => { void refresh(); }, []);
  const controls = (
    <div className="cfg-actions">
      {state === "error" && <span role="alert">{tr("Could not read the report.")}</span>}
      <button className="secondary" disabled={state === "loading"} onClick={refresh}>
        <RefreshCw size={15} />{tr(state === "loading" ? "Reading server status…" : "Refresh")}
      </button>
    </div>
  );
  return { data, setData, controls };
}

export function NetworkReport({ url }: { url?: string }) {
  const { data, controls } = useReport(api.bootStatus);
  const modes: Record<string, string> = { external: "External DHCP", proxy: "ProxyDHCP", dhcp: "Mist DHCP" };
  return (
    <div className="cfg-stack">
      <ConfigPanel title="Network and DHCP">
        {data && <>
          <dl className="cfg-info">
            <div><dt>{tr("DHCP mode")}</dt><dd>{tr(modes[data.mode] || "Unspecified")}</dd></div>
            <div><dt>{tr("Interface")}</dt><dd>{data.interface || "—"}</dd></div>
            <div><dt>{tr("Server Public URL")}</dt><dd>{url || "—"}</dd></div>
            {data.mode === "dhcp" && <>
              <div><dt>{tr("Address pool")}</dt><dd>{data.dhcp_start} – {data.dhcp_end}</dd></div>
              <div><dt>{tr("Gateway")}</dt><dd>{data.gateway || "—"}</dd></div>
              <div><dt>DNS</dt><dd>{data.dns || "—"}</dd></div>
            </>}
            <div><dt>{tr("TFTP directory")}</dt><dd><code>{data.tftp}</code></dd></div>
            <div><dt>{tr("Multicast base port")}</dt><dd>{data.mcast_port}</dd></div>
          </dl>
          {data.mode === "external" && <p className="cfg-message">{tr("Verify next-server and boot filenames on the external DHCP server. Mist cannot read its options.")}</p>}
        </>}
        {controls}
      </ConfigPanel>
      {data && <ConfigPanel title="Boot files">
        <table>
          <thead><tr><th>{tr("File")}</th><th>{tr("Size")}</th><th>{tr("Last modified")}</th></tr></thead>
          <tbody>{data.files.map((file) => (
            <tr key={file.name}>
              <td><code>{file.name}</code></td>
              <td>{file.size ? formatBytes(file.size) : tr("Missing or empty")}</td>
              <td>{file.modified ? new Date(file.modified * 1000).toLocaleString(document.documentElement.lang) : "—"}</td>
            </tr>
          ))}</tbody>
        </table>
        <p className="cfg-message">{tr("UEFI loaders are alternatives. For MSI with USB keyboards, check snponly-usb.efi. This list checks files on the server only.")}</p>
      </ConfigPanel>}
    </div>
  );
}

export function StorageReport({ images, onNotify }: { images: DiskImage[]; onNotify: NotifyFn }) {
  const { data, setData, controls } = useReport(api.storage);
  return (
    <div className="cfg-stack">
      <ConfigPanel title="Image storage">
        {data && Object.entries(data).map(([name, v]) => (
          <section key={name} className="cfg-volume">
            <strong>{name === "default" ? tr("Default storage") : name}</strong>
            <code>{v.path}</code>
            {v.total_bytes > 0 ? <>
              <meter min={0} max={v.total_bytes} value={v.total_bytes - v.free_bytes}
                aria-label={tr("Used space")} />
              <span>{formatBytes(v.free_bytes)} {tr("free of")} {formatBytes(v.total_bytes)}</span>
            </> : <strong>{tr("Offline")}</strong>}
            <span>{tr("Image definitions")} · {images.filter((i) => (i.volume || "default") === name).length}</span>
          </section>
        ))}
        <div className="cfg-actions">{controls}<AddStorage onAdded={setData} onNotify={onNotify} /></div>
      </ConfigPanel>
    </div>
  );
}

export function TaskErrors({ tasks }: { tasks: Task[] }) {
  const [filter, setFilter] = useState("");
  const failed = tasks.filter((t) => t.status === "failed" &&
    [t.host_name, t.image_name, t.error_message, "#" + t.id, tr(t.type)].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <ConfigPanel title="Recent task errors">
      <div className="cfg-fields">
        <label>{tr("Computer, image, error or ID")}
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
      </div>
      {failed.length ? <table>
        <thead><tr><th>{tr("Task")}</th><th>{tr("Computer")}</th><th>{tr("Error")}</th></tr></thead>
        <tbody>{failed.map((t) => (
          <tr key={t.id}>
            <td>#{t.id} · {tr(t.type)}<br />{t.finished_at && new Date(t.finished_at).toLocaleString(document.documentElement.lang)}</td>
            <td>{t.host_name || t.host_mac || "—"}<br />{t.image_name}</td>
            <td>{t.error_message || tr("No error details recorded.")}</td>
          </tr>
        ))}</tbody>
      </table> : <p className="cfg-message">{tr("No matching failures in recent tasks.")}</p>}
    </ConfigPanel>
  );
}
