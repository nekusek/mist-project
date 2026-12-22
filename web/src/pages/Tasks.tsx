import { useState } from "react";
import { ListChecks, Radio } from "lucide-react";
import { api } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { MulticastSessions } from "../components/MulticastSessions";
import { TaskQueue } from "../components/TaskQueue";
import { tr } from "../i18n";
import type { MulticastSession, NotifyFn, Task } from "../types";
import { isOpen, savedSpeedUnit, type SpeedUnit } from "../utils/tasks";

interface Props {
  admin: boolean;
  initialSessions: boolean;
  tasks: Task[];
  multicasts: MulticastSession[];
  onRefresh: () => void;
  onNotify: NotifyFn;
}

type Action = { kind: "clear" } | { kind: "task"; task: Task } | { kind: "session"; session: MulticastSession };

function confirmation(action: Action) {
  if (action.kind === "clear") {
    return {
      title: tr("Clear task history?"),
      message: tr("This permanently removes all completed, failed and cancelled tasks, including those outside the current view. Open tasks are kept."),
      confirmLabel: tr("Clear Finished"),
    };
  }
  if (action.kind === "session") {
    return {
      title: tr("Stop multicast session #{0}?", action.session.id),
      message: tr("All receivers will stop. Partially restored computers may not boot."),
      confirmLabel: tr("Cancel session"),
    };
  }
  const task = action.task;
  return {
    title: tr("Cancel task #{0} on {1}?", task.id, task.host_name || tr("Host #{0}", task.host_id)),
    message: [tr(task.type), task.image_name].filter(Boolean).join(" · ") + ". " +
      tr(task.type === "capture" ? "An incomplete capture cannot be used for deployment."
        : "Interrupting a restore may leave the computer unable to boot."),
    confirmLabel: tr("Cancel task"),
  };
}

export function Tasks({ tasks, multicasts, admin, initialSessions, onRefresh, onNotify }: Props) {
  const [sessions, setSessions] = useState(initialSessions);
  const [unit, setUnit] = useState<SpeedUnit>(savedSpeedUnit);
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const live = (m: MulticastSession) => m.status === "running" || m.status === "waiting";
  const running = multicasts.filter(live);

  async function confirm() {
    if (!pending || busy || !admin) return;
    setBusy(true);
    setPending(null);
    try {
      if (pending.kind === "task") {
        await api.cancelTask(pending.task.id);
        onNotify(tr("Cancelled task #{0}", pending.task.id));
      } else if (pending.kind === "session") {
        await api.cancelMulticast(pending.session.id);
        onNotify(tr("Cancelled multicast session #{0}", pending.session.id));
      } else {
        await api.clearCompletedTasks();
        onNotify(tr("Cleared finished tasks"));
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : tr("Action failed"), "error");
    } finally {
      await onRefresh();
      setBusy(false);
    }
  }

  return (
    <div className="task-page space-y-5">
      <div className="page-title">
        <h1>{tr("Tasks")}</h1>
        <div className="task-units" role="group" aria-label={tr("Transfer speed unit")}>
          {(["MB/s", "GB/min"] as const).map((value) => (
            <button key={value} aria-pressed={unit === value} onClick={() => {
              setUnit(value);
              localStorage.setItem("mist_transfer_unit", value);
            }}>{value}</button>
          ))}
        </div>
      </div>
      <div className="task-switch">
        <button aria-pressed={!sessions} onClick={() => setSessions(false)}>
          <ListChecks size={17} />{tr("Host Task Queue")} <span>{tasks.filter(isOpen).length}</span>
        </button>
        <button aria-pressed={sessions} onClick={() => setSessions(true)}>
          <Radio size={17} />Multicast <span>{running.length}</span>
        </button>
      </div>
      <div aria-busy={busy} inert={busy}>
        <div hidden={sessions}>
          <TaskQueue tasks={tasks} unit={unit} admin={admin}
            onCancel={(task) => setPending({ kind: "task", task })}
            onClear={() => setPending({ kind: "clear" })} />
        </div>
        {sessions && (
          <MulticastSessions sessions={[...running, ...multicasts.filter((m) => !live(m))]} unit={unit}
            onCancel={admin ? (session) => setPending({ kind: "session", session }) : undefined} />
        )}
      </div>
      {pending && admin && <ConfirmModal open {...confirmation(pending)} cancelLabel={tr("Go back")}
        onCancel={() => setPending(null)} onConfirm={confirm} />}
    </div>
  );
}
