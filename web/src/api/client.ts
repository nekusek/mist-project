import type {
  AuthState,
  DashboardData,
  DiskImage,
  Host,
  MulticastSession,
  NetInterfaceInfo,
  ReleaseInfo,
  Room,
  SettingsResponse,
  Task,
} from "../types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  authMe: () => request<AuthState>("/api/v1/auth/me"),
  authSetup: (username: string, password: string) =>
    request<{ user: AuthState["user"] }>("/api/v1/auth/setup", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  authLogin: (username: string, password: string) =>
    request<{ user: AuthState["user"] }>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  authLogout: () => request<{ ok: boolean }>("/api/v1/auth/logout", { method: "POST" }),

  dashboard: () => request<DashboardData>("/api/v1/dashboard"),
  interfaces: () => request<NetInterfaceInfo[]>("/api/v1/network/interfaces"),
  settings: () => request<SettingsResponse>("/api/v1/settings"),
  updateSettings: (payload: Record<string, string>) =>
    request<{ ok: boolean }>("/api/v1/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  checkUpdates: () => request<ReleaseInfo>("/api/v1/updates/check"),
  applyUpdate: () => request<ReleaseInfo>("/api/v1/updates/apply", { method: "POST" }),

  listRooms: () => request<Room[]>("/api/v1/rooms"),
  createRoom: (data: Partial<Room>) =>
    request<Room>("/api/v1/rooms", { method: "POST", body: JSON.stringify(data) }),
  updateRoom: (id: number, data: Partial<Room>) =>
    request<Room>(`/api/v1/rooms/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteRoom: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/rooms/${id}`, { method: "DELETE" }),
  wakeRoom: (id: number) =>
    request<{ woken_hosts: number; total_hosts: number }>(`/api/v1/rooms/${id}/wol`, {
      method: "POST",
    }),
  startRoomMulticast: (
    id: number,
    payload: {
      image_id: number;
      interface: string;
      mcast_addr: string;
      min_receivers: number;
      max_wait_sec: number;
      max_bitrate: string;
      ttl: number;
      wake_hosts: boolean;
    }
  ) =>
    request<MulticastSession>(`/api/v1/rooms/${id}/multicast`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listHosts: (roomId?: number) =>
    request<Host[]>(roomId ? `/api/v1/hosts?room_id=${roomId}` : "/api/v1/hosts"),
  createHost: (data: Partial<Host>) =>
    request<Host>("/api/v1/hosts", { method: "POST", body: JSON.stringify(data) }),
  updateHost: (id: number, data: Partial<Host>) =>
    request<Host>(`/api/v1/hosts/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteHost: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/hosts/${id}`, { method: "DELETE" }),
  wakeHost: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/hosts/${id}/wol`, { method: "POST" }),
  deployHost: (id: number, image_id: number, wake: boolean) =>
    request<Task>(`/api/v1/hosts/${id}/deploy`, {
      method: "POST",
      body: JSON.stringify({ image_id, wake }),
    }),
  captureHost: (id: number, image_id: number, wake: boolean) =>
    request<Task>(`/api/v1/hosts/${id}/capture`, {
      method: "POST",
      body: JSON.stringify({ image_id, wake }),
    }),

  listImages: () => request<DiskImage[]>("/api/v1/images"),
  createImage: (data: Partial<DiskImage>) =>
    request<DiskImage>("/api/v1/images", { method: "POST", body: JSON.stringify(data) }),
  updateImage: (id: number, data: Partial<DiskImage>) =>
    request<DiskImage>(`/api/v1/images/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteImage: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/images/${id}`, { method: "DELETE" }),

  listTasks: () => request<Task[]>("/api/v1/tasks"),
  cancelTask: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/tasks/${id}/cancel`, { method: "POST" }),

  listMulticast: () => request<MulticastSession[]>("/api/v1/multicast"),
  cancelMulticast: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/multicast/${id}/cancel`, { method: "POST" }),
};
