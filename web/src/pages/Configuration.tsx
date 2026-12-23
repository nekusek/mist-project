import { useState } from "react";
import {
  BookOpen, ExternalLink, Github, House, MonitorPlay, Scale, ScrollText, SlidersHorizontal,
  Users, Wrench, RefreshCw, Network, HardDrive, FileWarning,
} from "lucide-react";
import { ConfigPanel } from "../components/ConfigPanels";
import { tr } from "../i18n";
import type { AuditLog, Task, DiskImage, NetInterfaceInfo, NotifyFn, ServiceStatus, SettingsResponse } from "../types";
import { NetworkReport, StorageReport, TaskErrors } from "./SystemTools";
import { AuditLogs } from "./AuditLogs";
import { PXEMenu } from "./PXEMenu";
import { Accounts, ServerSettings, Updates } from "./Settings";

interface Props {
  admin: boolean;
  username: string;
  version: string;
  settings: SettingsResponse | null;
  services: ServiceStatus[];
  interfaces: NetInterfaceInfo[];
  images: DiskImage[];
  tasks: Task[];
  logs: AuditLog[];
  onNotify: NotifyFn;
  onRefresh: () => void;
}

const menu = [
  ["home", "Home", House, false],
  ["settings", "Mist Settings", SlidersHorizontal, true],
  ["pxe", "PXE menu", MonitorPlay, false],
  ["network", "Network and DHCP", Network, true],
  ["storage", "Image storage", HardDrive, true],
  ["users", "Administrator Accounts", Users, true],
  ["updates", "Software Updates", RefreshCw, true],
  ["errors", "Recent task errors", FileWarning, true],
  ["logs", "Activity log", ScrollText, false],
] as const;
type Section = (typeof menu)[number][0];

const serviceNames: Record<string, string> = { http: "HTTP", multicast: "Multicast", "boot files": "Boot files" };
const project = "https://github.com/nekusek/mist-project";
function ConfigurationHome({ version, username, settings, services, interfaces }: Props) {
  return (
    <div className="cfg-stack">
      <ConfigPanel title="Mist version information">
        <dl className="cfg-info">
          <div><dt>{tr("Current Version")}</dt><dd><code>{version || "—"}</code></dd></div>
          <div><dt>{tr("Server Public URL")}</dt><dd>{settings?.public_url || "—"}</dd></div>
          <div><dt>{tr("Signed in as")}</dt><dd>{username}</dd></div>
        </dl>
      </ConfigPanel>
      <ConfigPanel title="Service status">
        {services.length ? (
          <table>
            <thead><tr><th>{tr("Service")}</th><th>{tr("Status")}</th><th>{tr("Detail")}</th></tr></thead>
            <tbody>
              {services.map((service) => {
                const state = service.active ? "up" : service.detail === "idle" ? "idle" : "down";
                return (
                  <tr key={service.name}>
                    <td>{tr(serviceNames[service.name] ?? service.name)}</td>
                    <td><span className={"cfg-state " + state}>{tr(state === "up" ? "Running" : state === "idle" ? "Idle" : "Offline")}</span></td>
                    <td>{tr(service.detail === "idle" ? "No active sessions" : service.detail || "—")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <p className="cfg-message">{tr("Reading server status…")}</p>}
      </ConfigPanel>
      <ConfigPanel title="Network interfaces">
        {interfaces.length ? (
          <table>
            <thead><tr><th>{tr("Interface")}</th><th>MAC</th><th>{tr("IP addresses")}</th></tr></thead>
            <tbody>
              {interfaces.map((iface) => (
                <tr key={iface.name}>
                  <td><span className={"cfg-state " + (iface.up ? "up" : "down")}>
                    {iface.name}<span className="sr-only">{tr(iface.up ? "Online" : "Offline")}</span>
                  </span></td>
                  <td><code>{iface.mac || "—"}</code></td>
                  <td>{iface.addresses?.map((address) => <code key={address}>{address}</code>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="cfg-message">{tr("No network interfaces reported.")}</p>}
      </ConfigPanel>
    </div>
  );
}

export function Configuration(props: Props) {
  const { admin, settings, onNotify, interfaces, onRefresh } = props;
  const [section, setSection] = useState<Section>("home");
  // Keep form drafts while switching subpages, without fetching unused sections.
  const [visited, setVisited] = useState<Partial<Record<Section, boolean>>>({});
  const docs = document.documentElement.lang === "pl" ? "pl" : "en";
  return (
    <div className="configuration">
      <h1><Wrench size={20} />{tr("Mist Configuration")}</h1>
      <div className="cfg-layout">
        <aside>
          <nav aria-label={tr("Mist Configuration")}>
            {menu.map(([key, title, Icon, restricted]) => (!restricted || admin) && (
              <button key={key} type="button" aria-current={section === key ? "page" : undefined}
                onClick={() => {
                  setSection(key);
                  setVisited((prev) => ({ ...prev, [key]: true }));
                }}>
                <Icon size={16} />{tr(title)}
              </button>
            ))}
          </nav>
          <div className="cfg-links">
            <a href={project + "/blob/main/deploy/docs/operations-" + docs + ".md"} target="_blank" rel="noreferrer">
              <BookOpen size={15} />{tr("Documentation")}<ExternalLink size={12} />
            </a>
            <a href={project + "/blob/main/LICENSE"} target="_blank" rel="noreferrer">
              <Scale size={15} />{tr("License")}<ExternalLink size={12} />
            </a>
            <a href={project} target="_blank" rel="noreferrer">
              <Github size={15} />{tr("Mist on GitHub")}<ExternalLink size={12} />
            </a>
          </div>
        </aside>
        <div className="cfg-content">
          {section === "home" && <ConfigurationHome {...props} />}
          {admin && visited.settings && (
            <div hidden={section !== "settings"}>
              {settings ? <ServerSettings data={settings} interfaces={interfaces} onNotify={onNotify} onRefresh={onRefresh} />
                : <p className="cfg-message">{tr("Reading server status…")}</p>}
            </div>
          )}
          {visited.pxe && <div hidden={section !== "pxe"}>
            <PXEMenu registration={settings?.settings.registration_mode} dualBoot={settings?.settings.dual_boot}
              admin={admin} onNotify={onNotify} images={props.images} />
          </div>}
          {admin && section === "network" && <NetworkReport url={settings?.public_url} />}
          {admin && section === "storage" && <StorageReport images={props.images} onNotify={onNotify} />}
          {admin && section === "errors" && <TaskErrors tasks={props.tasks} />}
          {admin && section === "users" && <Accounts username={props.username} onNotify={onNotify} />}
          {admin && visited.updates && <div hidden={section !== "updates"}>
            <Updates version={props.version} repo={settings?.github_repo} onNotify={onNotify} />
          </div>}
          {section === "logs" && <AuditLogs logs={props.logs} />}
        </div>
      </div>
    </div>
  );
}
