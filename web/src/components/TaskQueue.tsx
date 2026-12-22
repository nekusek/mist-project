import { ArrowDownToLine, ArrowUpFromLine, Ban, Radio, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { tr } from "../i18n";
import type { Task } from "../types";
import { formatBytes, formatETA, statusColor } from "../utils/format";
import { filters, isOpen, taskQueue, transferSpeed, type SpeedUnit, type TaskFilter } from "../utils/tasks";
import { TaskError } from "./TaskError";

interface Props {
  tasks: Task[];
  unit: SpeedUnit;
  admin: boolean;
  onCancel: (task: Task) => void;
  onClear: () => void;
}

function Transfer({ task, unit }: { task: Task; unit: SpeedUnit }) {
  if (task.status === "failed") return <TaskError task={task} />;
  if (task.status === "pending") return <small>{tr("Waiting for PXE")}</small>;
  if (task.status !== "active") {
    return task.finished_at ? <small>{new Date(task.finished_at).toLocaleString(document.documentElement.lang)}</small> : <>—</>;
  }
  const speed = transferSpeed(task.speed_bps, unit, document.documentElement.lang);
  // Capture percentages indicate a partition stage. The compressed total isn't known yet.
  if (task.type === "capture") {
    return task.bytes_transferred > 0 ? (
      <><strong>{speed}</strong><small>{tr("Current file")} · {formatBytes(task.bytes_transferred)}</small></>
    ) : <small>{tr("Preparing capture")}</small>;
  }
  const percent = Math.max(0, Math.min(100, task.progress_percent));
  return (
    <>
      <div className="flex items-center gap-2">
        <div className="meter flex-1">
          <div className="task-fill" data-running={percent > 0 && percent < 100} style={{ width: percent + "%" }} />
        </div>
        <strong>{Math.floor(percent)}%</strong>
      </div>
      <small>
        {percent === 100 ? tr("Finishing restore") : task.type === "multicast_deploy" ? tr("Session #{0}", task.multicast_session_id)
          : [task.speed_bps > 0 && speed, task.eta_seconds > 0 && tr("{0} left", formatETA(task.eta_seconds))]
            .filter(Boolean).join(" · ") || tr("Waiting for transfer")}
      </small>
    </>
  );
}

export function TaskQueue({ tasks, unit, admin, onCancel, onClear }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const { rows, counts } = taskQueue(tasks, query, filter);
  const placeholder = tr("Computer, MAC, image or #ID");
  return (
    <section className="panel queue">
      <div className="queue-tools">
        <label className="queue-search">
          <Search size={16} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            aria-label={placeholder} placeholder={placeholder} />
        </label>
        {admin && (
          <button className="secondary" disabled={!tasks.some((t) => !isOpen(t))} onClick={onClear}>
            <Trash2 size={15} />{tr("Clear Finished")}
          </button>
        )}
      </div>
      <div className="queue-filters" role="group" aria-label={tr("Status")}>
        {filters.map((key) => (
          <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>
            {tr(key)} <span>{counts[key]}</span>
          </button>
        ))}
      </div>
      <div className="queue-line queue-heading" aria-hidden="true">
        <span>{tr("Computer")}</span><span>{tr("Task")} / {tr("Image")}</span>
        <span>{tr("Status")}</span><span>{tr("Progress / result")}</span>
      </div>
      <ul>
        {rows.map((task) => {
          const Icon = task.type === "capture" ? ArrowUpFromLine : task.type === "deploy" ? ArrowDownToLine : Radio;
          const name = task.host_name || tr("Host #{0}", task.host_id);
          const nic = [task.active_nic, task.link_speed_mbps > 0 && task.link_speed_mbps + " Mb/s"].filter(Boolean).join(" · ");
          return (
            <li className="queue-line" key={task.id}>
              <div className="queue-host">
                <strong>{name}</strong>
                <small>{task.host_mac}</small>
                {isOpen(task) && nic && <small>{nic}</small>}
              </div>
              <div className="queue-operation">
                <strong><Icon size={14} />{tr(task.type)} <span>#{task.id}</span></strong>
                <small>{task.image_name || "—"}</small>
              </div>
              <div className="queue-status">
                <span className={"badge " + statusColor(task.status)} data-status={task.status}>{tr(task.status)}</span>
              </div>
              <div className="queue-transfer"><Transfer task={task} unit={unit} /></div>
              {admin && isOpen(task) && (
                <button className="tool queue-cancel" title={tr("Cancel task")}
                  aria-label={tr("Cancel task") + " #" + task.id + " · " + name} onClick={() => onCancel(task)}>
                  <Ban />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!rows.length && (
        <div className="blank">
          {tr(tasks.length ? "No tasks match this filter." : "The queue is empty.")}
          {(query || filter !== "all") && <button onClick={() => {setQuery(""); setFilter("all");}}>{tr("Show all")}</button>}
        </div>
      )}
    </section>
  );
}
