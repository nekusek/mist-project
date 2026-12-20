import { tr } from "../i18n";
import { useState } from "react";
import { Pencil, Plus, Terminal, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { Modal } from "../components/Modal";
import type { NotifyFn, Snapin } from "../types";

interface Props {
  snapins: Snapin[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function Snapins({ snapins, onRefresh, onNotify }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Snapin | null>(null);
  const [confirmSnapin, setConfirmSnapin] = useState<Snapin | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [runWith, setRunWith] = useState("powershell.exe");
  const [runWithArgs, setRunWithArgs] = useState("-Command");
  const [command, setCommand] = useState("");
  const [timeoutSec, setTimeoutSec] = useState(300);
  const [enabled, setEnabled] = useState(true);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setDescription("");
    setRunWith("powershell.exe");
    setRunWithArgs("-Command");
    setCommand("");
    setTimeoutSec(300);
    setEnabled(true);
    setModalOpen(true);
  };

  const openEdit = (sn: Snapin) => {
    setEditing(sn);
    setName(sn.name);
    setDescription(sn.description);
    setRunWith(sn.run_with);
    setRunWithArgs(sn.run_with_args);
    setCommand(sn.command);
    setTimeoutSec(sn.timeout_sec);
    setEnabled(sn.enabled);
    setModalOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name,
        description,
        run_with: runWith,
        run_with_args: runWithArgs,
        command,
        timeout_sec: timeoutSec,
        enabled,
      };
      if (editing) {
        await api.updateSnapin(editing.id, payload);
        onNotify(tr('Snapin "{0}" updated', name));
      } else {
        await api.createSnapin(payload);
        onNotify(tr('Snapin "{0}" created', name));
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Failed to save snapin"), "error");
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-amber-700 dark:text-amber-300">
        {tr(
          "Definitions and assignments only. Executing snapins, renaming hosts and joining a domain require an enrolled OS agent, which is not included in this build.",
        )}
      </p>
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight">{tr("Snapins & Post-Deploy Scripts")}</h2>
          <p className="text-xs text-slate-500">
            {tr("Store reusable post-imaging commands, PowerShell scripts, and software deployment recipes.")}
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 text-sm font-medium cursor-pointer"
        >
          <Plus className="w-4 h-4" /> {tr("New Snapin")}{" "}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {snapins.map((sn) => (
          <div
            key={sn.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-500">
                  <Terminal className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-semibold text-sm">{sn.name}</div>
                  <div className="text-xs text-slate-500">{sn.description || tr("No description")}</div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => openEdit(sn)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setConfirmSnapin(sn)}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-slate-950 text-slate-200 p-3 font-mono text-xs overflow-x-auto">
              <div className="text-slate-400">
                {sn.run_with} {sn.run_with_args}
              </div>
              <div className="mt-1 text-emerald-400 whitespace-pre-wrap">{sn.command || "# empty"}</div>
            </div>
          </div>
        ))}
        {snapins.length === 0 && (
          <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
            {" "}
            {tr(
              "No snapins defined yet. Add PowerShell or Bash scripts to track post-imaging automation.",
            )}{" "}
          </div>
        )}
      </div>

      <Modal
        title={editing ? tr("Edit Snapin") : tr("Create Snapin")}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={save} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Snapin Name")}</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr("Install Software")}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Description")}</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr("Installs winget packages after Windows deploy")}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Run With")}</label>
              <input
                value={runWith}
                onChange={(e) => setRunWith(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{tr("Arguments")}</label>
              <input
                value={runWithArgs}
                onChange={(e) => setRunWithArgs(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{tr("Command / Script")}</label>
            <textarea
              rows={4}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs font-mono"
            />
          </div>
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />{" "}
              {tr("Enabled")}{" "}
            </label>
            <div className="flex items-center gap-2 text-xs">
              <span>{tr("Timeout (s)")}</span>
              <input
                type="number"
                min={10}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Number(e.target.value))}
                className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              {tr("Cancel")}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm rounded-lg bg-indigo-600 text-white font-medium cursor-pointer"
            >
              {tr("Save")}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!confirmSnapin}
        title={tr("Delete {0}", confirmSnapin?.name ?? "")}
        message={tr("Remove this snapin and unassign it from all workstations?")}
        onCancel={() => setConfirmSnapin(null)}
        onConfirm={async () => {
          if (!confirmSnapin) return;
          try {
            await api.deleteSnapin(confirmSnapin.id);
            onNotify(tr('Snapin "{0}" deleted', confirmSnapin.name));
            onRefresh();
          } catch (err) {
            onNotify(err instanceof Error ? err.message : tr("Failed to delete snapin"), "error");
          } finally {
            setConfirmSnapin(null);
          }
        }}
      />
    </div>
  );
}
