import { tr } from "../i18n";
import { useState } from "react";
import { ScrollText } from "lucide-react";
import type { AuditLog } from "../types";

interface Props {
  logs: AuditLog[];
}

export function AuditLogs({ logs }: Props) {
  const [query, setQuery] = useState("");
  const filtered = logs.filter((l) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      l.username.toLowerCase().includes(q) ||
      tr(l.action).toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      l.target.toLowerCase().includes(q) ||
      l.detail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">{tr("Audit & Imaging Reports")}</h2>
          <p className="text-xs text-slate-500">
            {tr("Complete activity trail across admins, scheduler jobs, and PXE workstations.")}
          </p>
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr("Filter by user, action, target...")}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm w-64"
        />
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">{tr("Timestamp")}</th>
              <th className="px-4 py-3">{tr("Actor")}</th>
              <th className="px-4 py-3">{tr("Action")}</th>
              <th className="px-4 py-3">{tr("Target")}</th>
              <th className="px-4 py-3">{tr("Detail")}</th>
              <th className="px-4 py-3">{tr("Source IP")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {filtered.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                  {new Date(l.created_at).toLocaleString(document.documentElement.lang)}
                </td>
                <td className="px-4 py-2.5 font-semibold">{l.username}</td>
                <td className="px-4 py-2.5 font-mono text-indigo-500">{tr(l.action)}</td>
                <td className="px-4 py-2.5">{l.target || "—"}</td>
                <td className="px-4 py-2.5 text-slate-500">
                  {l.target === "auth" ? tr(l.detail) : l.detail || "—"}
                </td>
                <td className="px-4 py-2.5 font-mono text-slate-500">{l.ip_address}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  <ScrollText className="w-5 h-5 mx-auto mb-2 opacity-40" />{" "}
                  {tr("No audit entries match your filter.")}{" "}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
