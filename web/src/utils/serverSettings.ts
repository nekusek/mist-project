import type { SettingsResponse } from "../types";

// Deliberately omit the server URL, interface names, credentials and PXE script.
export const portableFields = {
  max_active_tasks: "Maximum active unicast and capture jobs",
  session_hours: "Session duration (hours)",
  registration_mode: "PXE registration",
  host_prefix: "Computer name prefix",
  dual_boot: "Preferred system on dual-boot computers",
  image_os: "Operating system",
  image_layout: "Partition table",
  image_zstd: "Zstandard level",
  wol_broadcast: "Broadcast address",
  mcast_addr: "Multicast address",
  mcast_group_start: "Group deployment after timeout",
  mcast_min_receivers: "Min Receivers",
  mcast_max_wait_sec: "Max Wait (s)",
  mcast_max_bitrate: "Default Bitrate Limit",
  mcast_ttl: "Default TTL",
} as const;

export type Field = keyof typeof portableFields;
export const fields = Object.keys(portableFields) as Field[];
export type PortableSettings = Record<Field, string>;

export function serverValues(data: SettingsResponse) {
  const s = data.settings;
  const m = data.multicast_defaults;
  return {
    public_url: data.public_url,
    max_active_tasks: s.max_active_tasks || "100",
    session_hours: s.session_hours || "24",
    registration_mode: s.registration_mode || "all",
    host_prefix: s.host_prefix || "pc-",
    dual_boot: s.dual_boot || "windows",
    image_os: s.image_os || "windows",
    image_layout: s.image_layout || "gpt",
    image_zstd: s.image_zstd || "3",
    wol_broadcast: s.wol_broadcast || "255.255.255.255",
    mcast_interface: m.interface,
    mcast_addr: m.address,
    mcast_group_start: s.mcast_group_start || "all",
    mcast_min_receivers: String(m.min_receivers),
    mcast_max_wait_sec: String(m.max_wait_sec),
    mcast_max_bitrate: m.max_bitrate,
    mcast_ttl: String(m.ttl),
  };
}

const format = "mist-settings-v1";

export function exportSettings(values: PortableSettings) {
  const settings = Object.fromEntries(fields.map((key) => [key, values[key]]));
  return JSON.stringify({ format, settings }, null, 2);
}

export function importSettings(text: string): PortableSettings {
  const data = JSON.parse(text);
  const s = data?.settings;
  if (data?.format !== format || !s || Object.keys(s).length !== fields.length ||
    fields.some((key) => typeof s[key] !== "string" || s[key].length > 64) ||
    !["all", "minimum"].includes(s.mcast_group_start) ||
    !["all", "known", "disabled"].includes(s.registration_mode) ||
    !["windows", "ubuntu"].includes(s.dual_boot) ||
    !["windows", "linux", "other"].includes(s.image_os) ||
    !["gpt", "mbr"].includes(s.image_layout)) {
    throw new Error("Invalid settings file");
  }
  return s;
}
