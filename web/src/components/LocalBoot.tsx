import { tr } from "../i18n";
import type { Host } from "../types";

function systems(host: Host, dualBoot?: string) {
  const disks = (host.disks ?? []).filter((d) => !d.rm && d.tran !== "usb" && d.efi);
  const windows = disks.some((d) => d.efi?.windows);
  const ubuntu = disks.some((d) => d.efi?.shim || d.efi?.grub);
  const automatic = ubuntu && (!windows || dualBoot === "ubuntu") ? "Ubuntu" : "Windows";
  const detected = [windows && "Windows", ubuntu && "Ubuntu"].filter(Boolean).join(" + ");
  return { windows, ubuntu, automatic, detected, scanned: disks.length > 0 };
}

export function bootSummary(host: Host, dualBoot?: string) {
  const { detected, automatic, scanned } = systems(host, dualBoot);
  const preferred = host.local_boot ? (host.local_boot === "ubuntu" ? "Ubuntu" : "Windows") : automatic;
  const label = detected || (scanned ? tr("No matching EFI loader found") : tr("Refresh inventory in PXE"));
  return label + " · " + tr("{0} by default", preferred);
}

export function LocalBoot({ host, dualBoot, onChange }: { host: Host; dualBoot?: string; onChange: (host: Host) => void }) {
  const info = systems(host, dualBoot);
  const missing = info.scanned && host.local_boot && !info[host.local_boot];
  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <legend className="px-1 text-sm font-medium">{tr("UEFI boot")}</legend>
      <label className="block text-xs font-medium">
        {tr("Default PXE system")}
        <select
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          value={host.local_boot || ""}
          onChange={(e) => onChange({ ...host, local_boot: e.target.value as Host["local_boot"] })}
        >
          <option value="">{tr("Automatic ({0})", info.automatic)}</option>
          <option value="windows">Windows 11</option>
          <option value="ubuntu">Ubuntu Desktop</option>
        </select>
      </label>
      <div className="text-xs leading-relaxed">
        {info.detected ? <>{tr("Detected EFI loaders")} · <strong>{info.detected}</strong></>
          : info.scanned ? tr("No matching EFI loader found") : tr("Run Quick host registration in PXE to detect boot loaders.")}
        {missing && <p className="mt-1 text-amber-700 dark:text-amber-300">{tr("No matching loader in the last scan. Check the disk before booting.")}</p>}
      </div>
    </fieldset>
  );
}
