import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronsDownUp, ChevronsUpDown, ChevronDown } from "lucide-react";
import { tr } from "../i18n";

export function ConfigPanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="cfg-panel">
      <h2 className="cfg-heading">{tr(title)}</h2>
      {children}
    </section>
  );
}

export function ConfigGroups({ title, children }: { title: string; children: ReactNode }) {
  const groups = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const group = groups.current!;
    const sync = () => setExpanded(!group.querySelector(":scope > details:not([open])"));
    sync();
    group.addEventListener("toggle", sync, true);
    return () => group.removeEventListener("toggle", sync, true);
  }, []);
  function toggleAll() {
    groups.current?.querySelectorAll<HTMLDetailsElement>(":scope > details").forEach((section) => {
      section.open = !expanded;
    });
  }
  return (
    <div className="cfg-groups">
      <div className="cfg-toolbar">
        <h2>{tr(title)}</h2>
        <button type="button" onClick={toggleAll}>
          {expanded ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
          {tr(expanded ? "Collapse all" : "Expand all")}
        </button>
      </div>
      <div ref={groups} className="cfg-stack">
        {children}
      </div>
    </div>
  );
}

export function ConfigGroup({ title, children, initial = false }: { title: string; children: ReactNode; initial?: boolean }) {
  const [initiallyOpen] = useState(initial);
  return (
    <details className="cfg-panel" open={initiallyOpen}>
      <summary className="cfg-heading">{tr(title)}<ChevronDown size={16} /></summary>
      <div className="cfg-fields">{children}</div>
    </details>
  );
}
