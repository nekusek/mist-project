import { tr } from "../i18n";
import type { Task } from "../types";

export function TaskError({ task }: { task: Task }) {
  if (task.status !== "failed") return null;
  const message = task.error_message?.trim();
  return (
    <div className="mt-1 max-w-xs whitespace-normal text-xs text-rose-700 dark:text-rose-300 [overflow-wrap:anywhere]">
      {task.type === "capture" && message === "Capture failed at line 7"
        ? tr("Could not select the source disk. Check the computer’s disk inventory.")
        : message ? tr(message) : tr("No error details were recorded.")}
    </div>
  );
}
