import type {
  AuditLog,
  AuthState,
  BandwidthPoint, BootStatus,
  DashboardData, Diagnostics,
  DiskImage, DiskUsage,
  Host, HostGroup,
  MulticastSession,
  NetInterfaceInfo,
  PXESettings,
  ReleaseInfo,
  ScheduledTask,
  SettingsResponse,
  Snapin,
  Task,
  User,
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
  storage: () => request<Record<string,DiskUsage>>("/api/v1/storage"),
  authMe: () => request<AuthState>("/api/v1/auth/me"),
  authSetup: (username: string, password: string) =>
    request<{ user: AuthState["user"] }>("/api/v1/auth/setup", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  authLogin: (username: string, password: string) =>
    request<{ change_required?: boolean; user?: AuthState["user"] }>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),
  firstPassword: (username: string, password: string, code: string, newPassword: string) =>
    request<{ ok: boolean }>("/api/v1/auth/first-password", {
      method: "POST",
      body: JSON.stringify({ username, password, code, new_password: newPassword }),
    }),
  authLogout: () => request<{ ok: boolean }>("/api/v1/auth/logout", { method: "POST" }),

  dashboard: () => request<DashboardData>("/api/v1/dashboard"),
  bandwidth: () => request<BandwidthPoint[]>("/api/v1/bandwidth"),
  bootStatus: () => request<BootStatus>("/api/v1/network/boot"),
  interfaces: () => request<NetInterfaceInfo[]>("/api/v1/network/interfaces"),
  settings: () => request<SettingsResponse>("/api/v1/settings"),
  updateSettings: (payload: Record<string, string>) =>
    request<{ ok: boolean }>("/api/v1/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  checkUpdates: () => request<ReleaseInfo>("/api/v1/updates/check"),
  updateProgress: () => request<{stage:string}>("/api/v1/updates/progress"),
  applyUpdate: () => request<ReleaseInfo>("/api/v1/updates/apply", { method: "POST" }),

  pxeSettings: () => request<{ pxe: PXESettings; custom_background: boolean }>("/api/v1/pxe/settings"),
  updatePXESettings: (pxe: PXESettings) =>
    request<PXESettings>("/api/v1/pxe/settings", { method: "PUT", body: JSON.stringify(pxe) }),
  pxePreview: () => request<{ script: string }>("/api/v1/pxe/preview"),
  uploadPXEBG: async (file: File) => {
    const res = await fetch("/api/v1/ipxe/bg.png", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "image/png" },
      body: file,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(body.error || "Upload failed");
    }
    return res.json() as Promise<{ ok: boolean }>;
  },
  deletePXEBG: () => request<{ ok: boolean }>("/api/v1/ipxe/bg.png", { method: "DELETE" }),

  verifyImage: (id:number)=>request<{sha256:boolean}>(`/api/v1/images/${id}/verify`,{method:"POST"}),
  diagnostics: ()=>request<Diagnostics>("/api/v1/multicast/diagnostics"),
  receivers: (id:number)=>request<Task[]>(`/api/v1/multicast/${id}/clients`),
  startMulticast: (data:Record<string,unknown>)=>request<MulticastSession>("/api/v1/multicast",{method:"POST",body:JSON.stringify(data)}),
  listGroups:()=>request<HostGroup[]>("/api/v1/host-groups"),
  saveGroup:({id,name,host_ids}:HostGroup)=>request<HostGroup>("/api/v1/host-groups"+(id?"/"+id:""),{method:id?"PUT":"POST", body:JSON.stringify({name,host_ids})}),
  deleteGroup:(id:number)=>request<{ok:boolean}>("/api/v1/host-groups/"+id,{method:"DELETE"}),
  attachStorage:(name:string,path:string)=>request<Record<string,DiskUsage>>("/api/v1/storage",{method:"POST",body:JSON.stringify({name,path})}),
  listHosts: () => request<Host[]>("/api/v1/hosts"),
  createHost: (data: Partial<Host>) =>
    request<Host>("/api/v1/hosts", { method: "POST", body: JSON.stringify(data) }),
  updateHost: (id: number, data: Partial<Host>) =>
    request<Host>(`/api/v1/hosts/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteHost: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/hosts/${id}`, { method: "DELETE" }),
  batchHosts: (payload: {
    action: "wol" | "deploy" | "delete";
    host_ids: number[];
    image_id?: number;
    wake?: boolean;
  }) =>
    request<{ affected: number }>("/api/v1/hosts/batch", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getHostSnapins: (id: number) =>
    request<{ snapin_ids: number[] }>(`/api/v1/hosts/${id}/snapins`),
  setHostSnapins: (id: number, snapin_ids: number[]) =>
    request<{ ok: boolean }>(`/api/v1/hosts/${id}/snapins`, {
      method: "PUT",
      body: JSON.stringify({ snapin_ids }),
    }),
  importHostsCSV: (csv: string) =>
    request<{ imported: number }>("/api/v1/hosts/import", {
      method: "POST",
      body: JSON.stringify({ csv }),
    }),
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
  clearCompletedTasks: () =>
    request<{ ok: boolean }>("/api/v1/tasks/clear-completed", { method: "POST" }),
  cancelTask: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/tasks/${id}/cancel`, { method: "POST" }),

  listMulticast: () => request<MulticastSession[]>("/api/v1/multicast"),
  cancelMulticast: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/multicast/${id}/cancel`, { method: "POST" }),

  listSnapins: () => request<Snapin[]>("/api/v1/snapins"),
  createSnapin: (data: Partial<Snapin>) =>
    request<Snapin>("/api/v1/snapins", { method: "POST", body: JSON.stringify(data) }),
  updateSnapin: (id: number, data: Partial<Snapin>) =>
    request<Snapin>(`/api/v1/snapins/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  deleteSnapin: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/snapins/${id}`, { method: "DELETE" }),

  listSchedules: () => request<ScheduledTask[]>("/api/v1/schedules"),
  createSchedule: (data: Partial<ScheduledTask>) =>
    request<ScheduledTask>("/api/v1/schedules", { method: "POST", body: JSON.stringify(data) }),
  toggleSchedule: (id: number, enabled: boolean) =>
    request<{ ok: boolean }>(`/api/v1/schedules/${id}/toggle`, {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  deleteSchedule: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/schedules/${id}`, { method: "DELETE" }),

  listAuditLogs: () => request<AuditLog[]>("/api/v1/audit-logs"),

  listUsers: () => request<User[]>("/api/v1/users"),
  createUser: (username: string, password: string, role = "admin") =>
    request<User>("/api/v1/users", { method: "POST", body: JSON.stringify({ username, password, role }) }),
  changeUserPassword: (id: number, password: string) =>
    request<{ ok: boolean }>(`/api/v1/users/${id}/password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  deleteUser: (id: number) =>
    request<{ ok: boolean }>(`/api/v1/users/${id}`, { method: "DELETE" }),
};
