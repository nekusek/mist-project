import { tr } from "../i18n";
import type { Host } from "../types";


type Disk = NonNullable<Host["disks"]>[number];
type Direction = "capture" | "deploy";

function description(d: Disk) {
  const size = d.size >= 1e9 ? Math.round(d.size / 1e9) + " GB" : Math.round(d.size / 1e6) + " MB";
  return [d.model?.trim(), size, d.name].filter(Boolean).join(" · ");
}

export function diskLabel(host: Host, mode: Direction) {
  const id = host[`${mode}_disk_id`];
  if (!id) return tr("Automatic (one fixed disk only)");
  const disk = host.disks?.find((d) => d.id === id);
  return disk ? [description(disk), disk.serial?.trim()].filter(Boolean).join(" · ") : tr("Selected disk unavailable");
}

export function HostDisks({ host, onChange }: { host: Host; onChange: (host: Host) => void }) {
  const disks = host.disks ?? [];
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <legend className="px-1 text-sm font-medium">{tr("Imaging disks")}</legend>
      {(["capture", "deploy"] as const).map((mode) => {
        const key = `${mode}_disk_id` as const;
        const id = host[key] || "";
        const selected = id && disks.find((d) => d.id === id);
        return (
          <label key={mode} className="block text-xs font-medium">
            {mode === "capture" ? tr("Capture source") : tr("Deployment target")}
            <select
              className="mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              value={id}
              onChange={(e) => onChange({ ...host, [key]: e.target.value })}
            >
              <option value="">{tr("Automatic (one fixed disk only)")}</option>
              {id && !disks.some((d) => d.id === id) && (
                <option disabled value={id}>{tr("Selected disk unavailable")}</option>
              )}
              {disks.map((d) => (
                <option key={d.name} value={d.id || "disabled-" + d.name} disabled={!d.id}>
                  {description(d)}{!d.id && tr(" (unavailable)")}
                </option>
              ))}
            </select>
            {selected && <span className="block mt-1 text-xs font-normal break-all">{tr("Serial Number")} · {selected.serial.trim()}</span>}
          </label>
        );
      })}
      <p className="text-xs leading-relaxed">
        {disks.length === 0
          ? tr("Run Quick host registration in PXE to list this computer’s disks.")
          : tr("With multiple disks, choose a disk for each operation you use. Deployment overwrites data on the target.")}
      </p>
    </fieldset>
  );
}
