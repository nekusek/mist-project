import { useState } from "react";
import { HardDrive } from "lucide-react";
import { api } from "../api/client";
import { tr } from "../i18n";
import type { DiskUsage, NotifyFn } from "../types";
import { Modal } from "./Modal";

interface Props {
  onAdded: (volumes: Record<string, DiskUsage>) => void;
  onNotify: NotifyFn;
}

export function AddStorage({ onAdded, onNotify }: Props) {
  const [storageOpen, setStorageOpen] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [storageError, setStorageError] = useState("");
  const attachStorage = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name")).trim();
    setAttaching(true);
    setStorageError("");
    try {
      onAdded(await api.attachStorage(name, String(form.get("path")).trim()));
      setStorageOpen(false);
      onNotify(tr("Storage added. Choose it when creating a new image."));
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : "Could not save storage configuration");
    } finally {
      setAttaching(false);
    }
  };

  return (
    <>
      <button
        className="secondary"
        onClick={() => {
          setStorageError("");
          setStorageOpen(true);
        }}
      >
        <HardDrive size={16} />
        {tr("Add storage")}
      </button>
      <Modal title={tr("Add storage")} open={storageOpen} onClose={() => setStorageOpen(false)}>
        <form className="space-y-4 text-sm" onSubmit={attachStorage}>
          <p>
            {tr(
              "Use an existing empty directory on the Mist server under /mnt, /srv or /media. For a separate disk, check that it is mounted first.",
            )}
          </p>
          <label className="block">
            {tr("Storage name")}
            <input
              name="name"
              className="field"
              placeholder="ssd-2"
              required
              pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{0,127}"
              maxLength={128}
            />
          </label>
          <label className="block">
            {tr("Server directory")}
            <input name="path" className="field font-mono" placeholder="/mnt/ssd-2" required />
          </label>
          <p className="text-xs text-slate-500">
            {tr(
              "Mist checks write access and creates a .mist-volume marker. Existing images stay in place. A folder on the same disk shares its free space.",
            )}
          </p>
          {storageError && (
            <p role="alert" className="text-rose-600">
              {tr(storageError)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="secondary" onClick={() => setStorageOpen(false)}>
              {tr("Cancel")}
            </button>
            <button className="primary" disabled={attaching}>
              {tr("Connect storage")}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
