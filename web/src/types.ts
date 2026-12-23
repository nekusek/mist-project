export interface User {
  id: number;
  username: string;
  role: string;
  created_at?: string;
}

export interface AuthState {
  setup_required: boolean;
  authenticated: boolean;
  user: User | null;
  version: string;
}

export interface HostNIC {
  id: number;
  host_id: number;
  mac_address: string;
  interface_name: string;
  link_speed_mbps: number;
  driver: string;
  is_primary: boolean;
  last_carrier: boolean;
}

export interface Host {
  board_model:string;
  local_boot?: "" | "windows" | "ubuntu";
  disks?: {
    id?: string;
    name: string;
    model: string;
    serial: string;
    size: number;
    rm?: boolean;
    tran?: string;
    efi?: { windows: boolean; shim: boolean; grub: boolean };
  }[];
  capture_disk_id?: string;
  deploy_disk_id?: string;
  id: number;
  name: string;
  room_id: number | null;
  room_name?: string;
  primary_mac: string;
  ip_address: string;
  image_id: number | null;
  arch: string;
  boot_mode: string;
  manufacturer: string;
  product_name: string;
  serial_number: string;
  cpu_model: string;
  ram_bytes: number;
  disk_model: string;
  disk_size_bytes: number;
  notes: string;
  asset_tag: string;
  enabled: boolean;
  ad_join: boolean;
  ad_domain: string;
  ad_ou: string;
  hostname_changer: boolean;
  nics?: HostNIC[];
  last_seen_at: string | null;
}

export interface ImagePartition {
  number: number;
  device: string;
  file_name: string;
  filesystem: string;
  size_bytes: number;
  compressed_bytes: number;
  label?: string;
  resizable: boolean;
}

export interface ImageManifest {
  schema_version: number;
  disk_layout: string;
  source_disk: string;
  disk_size_bytes: number;
  compression: string;
  partitions: ImagePartition[];
}

export interface DiskImage {
  id: number;
  name: string;
  slug: string;
  os_type: string;
  disk_layout: string;
  volume?: string;
  partition_number?: number;
  image_type: string;
  resizable: boolean;
  is_protected: boolean;
  is_enabled: boolean;
  zstd_level: number;
  size_bytes: number;
  compressed_bytes: number;
  compression: string;
  description: string;
  manifest?: ImageManifest | null;
  captured_at: string | null;
}

export interface Task {
  finished_at?: string | null;
  ready_partition:number;
  link_speed_mbps:number;
  id: number;
  type: "deploy" | "capture" | "multicast_deploy";
  host_id: number;
  host_name?: string;
  host_mac?: string;
  room_id: number | null;
  image_id: number;
  image_name?: string;
  multicast_session_id: number | null;
  status: "pending" | "active" | "completed" | "failed" | "cancelled";
  progress_percent: number;
  speed_bps: number;
  bytes_transferred: number;
  bytes_total: number;
  eta_seconds: number;
  active_nic: string;
  active_mac: string;
  error_message?: string;
  created_at: string;
}

export interface MulticastSession {
  name:string;
  bytes_total:number;
  bytes_sent:number;
  average_bps:number;
  retransmissions:number|null;
  id: number;
  room_id: number | null;
  room_name?: string;
  image_id: number;
  image_name?: string;
  status: "waiting" | "running" | "completed" | "failed" | "cancelled";
  interface_name: string;
  mcast_addr: string;
  port: number;
  min_receivers: number;
  max_wait_sec: number;
  max_bitrate: string;
  ttl: number;
  connected_clients: number;
  current_partition: number;
  total_partitions: number;
  progress_percent: number;
  speed_bps: number;
  error_message?: string;
  created_at: string;
}

export interface Snapin {
  id: number;
  name: string;
  description: string;
  run_with: string;
  run_with_args: string;
  command: string;
  timeout_sec: number;
  enabled: boolean;
  created_at: string;
}

export interface ScheduledTask {
  id: number;
  name: string;
  action: "wol" | "deploy" | "multicast_deploy";
  target_type: "room" | "host" | "all";
  target_id: number;
  target_name?: string;
  image_id: number | null;
  image_name?: string;
  schedule_type: "once" | "recurring";
  run_at: string | null;
  cron_expr: string;
  wake_hosts: boolean;
  enabled: boolean;
  last_run_at: string | null;
  created_at: string;
}

export interface AuditLog {
  id: number;
  username: string;
  action: string;
  target: string;
  detail: string;
  ip_address: string;
  created_at: string;
}

export interface PXESettings {
  extended: boolean;
  order?:string;
  menu_title: string;
  timeout_sec: number;
  default_item: string;
  theme: string;
  deploy_pin: string;
  kernel_args: string;
  show_quick_image: boolean;
  show_capture: boolean;
  show_multicast: boolean;
  show_diag: boolean;
  use_background: boolean;
}

export type NotifyKind = "success" | "error" | "info";
export type NotifyFn = (msg: string, kind?: NotifyKind) => void;

export interface BandwidthPoint {
  ts: number;
  bps: number;
}

export interface ServiceStatus {
  name: string;
  active: boolean;
  detail?: string;
}

export interface DiskUsage {
  path: string;
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
  used_percent: number;
}

export interface Metrics { cpu: number | null; ram_total: number; ram_used: number; interface: string }
export interface Diagnostics { installed:boolean; sender:string; origin:string; local_ip:boolean; igmp:string; interfaces:{name:string; up:boolean; carrier:string; speed:number; multicast:boolean; drops:number}[] }
export interface DashboardData {
  metrics: Metrics;
  version: string;
  counts: {
    rooms: number;
    hosts: number;
    images: number;
    active_tasks: number;
    active_multicast: number;
  };
  services: ServiceStatus[];
  disk: DiskUsage;
  recent_tasks: Task[];
  multicast_sessions: MulticastSession[];
}

export interface NetInterfaceInfo {
  name: string;
  mac: string;
  addresses: string[];
  up: boolean;
}

export interface BootStatus {
  mode: string;
  interface: string;
  tftp: string;
  dhcp_start: string;
  dhcp_end: string;
  gateway: string;
  dns: string;
  mcast_port: number;
  files: { name: string; size: number; modified: number }[];
}

export interface MulticastDefaults {
  address: string;
  interface: string;
  min_receivers: number;
  max_wait_sec: number;
  max_bitrate: string;
  ttl: number;
}

export interface SettingsResponse {
  settings: Record<string, string>;
  multicast_defaults: MulticastDefaults;
  public_url: string;

  github_repo: string;
}

export interface ReleaseInfo {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_url: string;
  release_notes: string;
  published_at: string;
}

export interface WSEvent {
  type: "task_update" | "multicast_update" | "host_seen" | "sample";
  payload: unknown;
}

export interface HostGroup {
  id: number;
  name: string;
  host_ids: number[];
}
