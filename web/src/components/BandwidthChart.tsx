import type { BandwidthPoint } from "../types";
import { formatSpeed } from "../utils/format";

interface Props {
  points: BandwidthPoint[];
  currentBps: number;
}

export function BandwidthChart({ points, currentBps }: Props) {
  const width = 560;
  const height = 150;
  const pad = 10;

  const series = points.length >= 2 ? points : [{ ts: 0, bps: 0 }, { ts: 1, bps: currentBps }];
  const maxVal = Math.max(...series.map((p) => p.bps), currentBps, 1024 * 1024);

  const coords = series.map((pt, idx) => {
    const x = pad + (idx / (series.length - 1)) * (width - pad * 2);
    const y = height - pad - (pt.bps / maxVal) * (height - pad * 2);
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${height - pad} L${coords[0].x.toFixed(1)},${height - pad} Z`;

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <div>
          <span className="text-2xl font-bold tracking-tight tabular-nums">{formatSpeed(currentBps)}</span>
          <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">Live aggregate throughput</span>
        </div>
        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">Peak: {formatSpeed(maxVal)}</span>
      </div>
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/60 p-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36 overflow-visible">
          <defs>
            <linearGradient id="mistBwGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6366f1" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="4 4" />
          <path d={areaPath} fill="url(#mistBwGrad)" />
          <path d={linePath} fill="none" stroke="#6366f1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}
