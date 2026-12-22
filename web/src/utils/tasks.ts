import type { Task } from "../types";

export const filters = ["all", "active", "pending", "completed", "failed", "cancelled"] as const;
export type TaskFilter = (typeof filters)[number];
export type SpeedUnit = "MB/s" | "GB/min";

export function savedSpeedUnit(): SpeedUnit {
  return localStorage.getItem("mist_transfer_unit") === "GB/min" ? "GB/min" : "MB/s";
}

export function isOpen(task: Task) {
  return task.status === "active" || task.status === "pending";
}

export function taskQueue(tasks: Task[], search: string, filter: TaskFilter) {
  const query = search.trim().toLowerCase();
  const mac = query.replace(/[:-]/g, "");
  const counts = { all: 0, active: 0, pending: 0, completed: 0, failed: 0, cancelled: 0 };
  const rows = tasks.filter((task) => {
    if (query.startsWith("#")) {
      if (String(task.id) !== query.slice(1)) return false;
    } else if (query) {
      const match = [task.host_name, task.image_name, String(task.id)]
        .some((value) => value?.toLowerCase().includes(query));
      const matchMAC = mac && [task.host_mac, task.active_mac]
        .some((value) => value?.toLowerCase().replace(/[:-]/g, "").includes(mac));
      if (!match && !matchMAC) return false;
    }
    counts.all++;
    counts[task.status]++;
    return filter === "all" || task.status === filter;
  });
  const rank = (t: Task) => t.status === "active" ? 0 : t.status === "pending" ? 1 : 2;
  rows.sort((a, b) => rank(a) - rank(b) || b.id - a.id);
  return { counts, rows };
}

// The stream API reports compressed bytes per second. Use decimal network units.
export function transferSpeed(bytesPerSecond: number, unit: SpeedUnit, locale: string) {
  if (!(bytesPerSecond > 0)) return "—";
  const value = unit === "GB/min" ? bytesPerSecond * 60 / 1e9 : bytesPerSecond / 1e6;
  return value.toLocaleString(locale, { maximumSignificantDigits: 3 }) + " " + unit;
}
