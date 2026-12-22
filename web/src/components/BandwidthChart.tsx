import { tr } from "../i18n";
import { useId } from "react";
import type { BandwidthPoint } from "../types";
import { formatSpeed } from "../utils/format";
import { transferSpeed, type SpeedUnit } from "../utils/tasks";

interface Props {
  points: BandwidthPoint[];
  currentBps: number;
  unit?: SpeedUnit;
}

export function BandwidthChart({ points, currentBps, unit }: Props) {
  const id = useId();
  if (points.length < 2) return <p className="blank">{tr("Waiting for network samples…")}</p>;
  const rate = (bps: number) => {
    if (!bps) return unit ? "0 " + unit : "0 B/s";
    return unit ? transferSpeed(bps, unit, document.documentElement.lang) : formatSpeed(bps);
  };
  const peak = Math.max(0, ...points.map((p) => p.bps));
  const top = Math.max(1, peak * 1.12);
  const last = points[points.length - 1].ts;
  const span = Math.max(59, last - points[0].ts);
  const coords = points.map((p) => [600 * (1 - (last - p.ts) / span), 125 - (120 * p.bps) / top]);
  const line = coords.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  return (
    <div>
      <div className="rate flex items-baseline justify-between gap-2 mb-2 tabular-nums">
        <strong className="text-xl">{rate(currentBps)}</strong>
        <span className="text-xs text-slate-500">
          {tr("Peak")} {rate(peak)}
        </span>
      </div>
      <svg
        viewBox="0 0 600 130"
        preserveAspectRatio="none"
        className="w-full h-32"
        role="img"
        aria-label={tr("Transfer rate over the last minute")}
      >
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor="#416dfa" stopOpacity=".26" />
            <stop offset="100%" stopColor="#416dfa" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[5, 35, 65, 95, 125].map((y) => (
          <path key={y} d={`M0 ${y}H600`} stroke="currentColor" opacity=".14" strokeDasharray="2 2" />
        ))}
        <g className="traffic-trace">
          <path d={`${line} L600 125 L${coords[0][0]} 125 Z`} fill={`url(#${id})`} />
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </g>
      </svg>
      <div className="flex justify-between text-[11px] text-slate-500">
        <span>−60s</span>
        <span>−45s</span>
        <span>−30s</span>
        <span>−15s</span>
        <span>{tr("Now")}</span>
      </div>
    </div>
  );
}
