import { useState } from "react";
import { FolderPlus, Pencil, Trash2 } from "lucide-react";
import { api } from "../api/client";
import { tr } from "../i18n";
import type { Host, HostGroup, NotifyFn } from "../types";
import { Modal } from "./Modal";
import { ConfirmModal } from "./ConfirmModal";

export function GroupSelect({
  groups,
  value,
  onChange,
}: {
  groups: HostGroup[];
  value: number;
  onChange: (id: number) => void;
}) {
  return (
    <select
      className="secondary max-w-full"
      value={value}
      aria-label={tr("Computer group")}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      <option value={0}>{tr("All computers")}</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name} ({g.host_ids.length})
        </option>
      ))}
    </select>
  );
}

interface Props {
  hosts: Host[];
  active?: HostGroup;
  selected: number[];
  onChange: (id: number) => void;
  onRefresh: () => void;
  onNotify: NotifyFn;
}

export function GroupEditor({ hosts, active, selected, onChange, onRefresh, onNotify }: Props) {
  const [draft, setDraft] = useState<HostGroup | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const start = (group?: HostGroup) => {
    setFilter("");
    setDraft(group ?? { id: 0, name: "", host_ids: selected });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    try {
      const group = await api.saveGroup(draft);
      setDraft(null);
      await onRefresh();
      onChange(group.id);
      onNotify(tr("Group saved"));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : tr("Action failed"), "error");
    } finally {
      setBusy(false);
    }
  };
  const matches = hosts.filter((h) =>
    (h.name + " " + h.primary_mac).toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      {active && (
        <>
          <button className="tool" title={tr("Edit group")} onClick={() => start(active)}>
            <Pencil />
          </button>
          <button className="tool" title={tr("Delete group")} onClick={() => setConfirm(true)}>
            <Trash2 />
          </button>
        </>
      )}
      <button className="secondary" onClick={() => start()}>
        <FolderPlus size={16} />
        {tr("New group")}
      </button>
      <Modal open={!!draft} title={tr(draft?.id ? "Edit group" : "New group")} onClose={() => setDraft(null)}>
        {draft && (
          <form className="space-y-4" onSubmit={save}>
            <label className="block text-sm">
              {tr("Group name")}
              <input
                className="field"
                autoFocus
                maxLength={80}
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <input
              className="field text-sm"
              aria-label={tr("Search computers")}
              placeholder={tr("Search computers")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <div className="max-h-60 overflow-auto">
              {matches.map((h) => (
                <label key={h.id} className="flex items-center gap-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.host_ids.includes(h.id)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        host_ids: e.target.checked
                          ? [...draft.host_ids, h.id]
                          : draft.host_ids.filter((id) => id !== h.id),
                      })
                    }
                  />
                  {h.name} {!h.enabled && tr("Disabled")}
                  <span className="ml-auto font-mono text-xs text-slate-500">{h.primary_mac}</span>
                </label>
              ))}
              {!matches.length && <p>{tr("No results")}</p>}
            </div>
            <div className="flex items-center justify-between gap-2">
              <small>
                {tr("Selected computers")} · {draft.host_ids.length}
              </small>
              <button className="primary" disabled={busy || !draft.name.trim() || !draft.host_ids.length}>
                {tr("Save group")}
              </button>
            </div>
          </form>
        )}
      </Modal>
      <ConfirmModal
        open={confirm && !!active}
        title={tr("Delete group")}
        message={tr("Remove group “{0}”? The computers and their tasks will remain.", active?.name)}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          if (!active) return;
          try {
            await api.deleteGroup(active.id);
            setConfirm(false);
            onChange(0);
            onRefresh();
            onNotify(tr("Group deleted"));
          } catch (err) {
            onNotify(err instanceof Error ? err.message : tr("Action failed"), "error");
          }
        }}
      />
    </>
  );
}
