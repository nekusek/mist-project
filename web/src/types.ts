export interface User {
  id: number;
  username: string;
  role: string;
}

export interface AuthState {
  setup_required: boolean;
  authenticated: boolean;
  user: User | null;
  version: string;
}

export interface Room {
  id: number;
  name: string;
  description: string;
  subnet_cidr: string;
  broadcast_ip: string;
  default_image_id: number | null;
  host_count?: number;
  created_at: string;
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
  resizable: boolean;
  size_bytes: number;
  compressed_bytes: number;
  compression: string;
  description: string;
  manifest?: ImageManifest | null;
  captured_at: string | null;
}

export interface Task {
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

export interface DashboardData {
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

export interface MulticastDefaults {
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
  agent_token: string;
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
  type: "task_update" | "multicast_update" | "host_seen";
  payload: unknown;
}
