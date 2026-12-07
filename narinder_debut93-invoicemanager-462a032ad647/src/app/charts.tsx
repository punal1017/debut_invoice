import { formatINR } from "@/lib/money";

export type Seg = { label: string; value: number; color: string };

/** Donut chart with a center total and a labelled legend (identity is never
 * color-alone — every segment is named with its count and %). */
export function Donut({ segments, total }: { segments: Seg[]; total: number }) {
  const r = 58;
  const cx = 80;
  const c = 2 * Math.PI * r;
  const sum = segments.reduce((a, s) => a + s.value, 0) || 1;
  let acc = 0;

  return (
    <div style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}>
      <svg width={160} height={160} viewBox="0 0 160 160" role="img" aria-label="Invoice status breakdown">
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="#eef2f7" strokeWidth={20} />
        {segments.map((s) => {
          const frac = s.value / sum;
          const seg = (
            <circle
              key={s.label}
              cx={cx} cy={cx} r={r} fill="none"
              stroke={s.color} strokeWidth={20}
              strokeDasharray={`${frac * c} ${c}`}
              strokeDashoffset={-acc * c}
              transform={`rotate(-90 ${cx} ${cx})`}
              strokeLinecap="butt"
            />
          );
          acc += frac;
          return seg;
        })}
        <text x={cx} y={cx - 4} textAnchor="middle" fontSize="26" fontWeight="750" fill="#0f172a">{total}</text>
        <text x={cx} y={cx + 16} textAnchor="middle" fontSize="11" fill="#94a3b8">Total invoices</text>
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {segments.map((s) => (
          <div key={s.label} className="k" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <span className="sw" style={{ width: 11, height: 11, borderRadius: 3, background: s.color }} />
            <span style={{ color: "#475569" }}>{s.label}</span>
            <strong style={{ marginLeft: "auto" }}>{s.value}</strong>
            <span className="muted">({Math.round((s.value / sum) * 100)}%)</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export type MonthBar = { label: string; pending: number; completed: number };

/** Grouped bar chart: pending (amber) vs completed (indigo), CVD-validated,
 * with a legend. Values are paise; axis shown in ₹. */
export function PaymentBars({ data }: { data: MonthBar[] }) {
  const W = 460, H = 190, padL = 44, padB = 26, padT = 8;
  const plotH = H - padB - padT;
  const max = Math.max(1, ...data.flatMap((d) => [d.pending, d.completed]));
  const groupW = (W - padL) / Math.max(1, data.length);
  const barW = Math.min(16, groupW / 3);
  const PENDING = "#f59e0b", COMPLETED = "#6366f1";
  const ticks = [0, max / 2, max];

  return (
    <div>
      <div className="legend" style={{ marginBottom: 8 }}>
        <span className="k"><span className="sw" style={{ background: PENDING }} /> Pending</span>
        <span className="k"><span className="sw" style={{ background: COMPLETED }} /> Completed</span>
      </div>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Monthly pending vs completed payments">
        {ticks.map((t, i) => {
          const y = padT + plotH - (t / max) * plotH;
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={W} y2={y} stroke="#eef2f7" />
              <text x={padL - 8} y={y + 3} textAnchor="end" fontSize="10" fill="#94a3b8">
                ₹{t >= 100000 ? `${Math.round(t / 100000)}L` : t >= 1000 ? `${Math.round(t / 1000)}k` : Math.round(t / 100)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const gx = padL + i * groupW + groupW / 2;
          const ph = (d.pending / max) * plotH;
          const ch = (d.completed / max) * plotH;
          const base = padT + plotH;
          return (
            <g key={d.label}>
              <rect x={gx - barW - 1} y={base - ph} width={barW} height={ph} rx={3} fill={PENDING} />
              <rect x={gx + 1} y={base - ch} width={barW} height={ch} rx={3} fill={COMPLETED} />
              <text x={gx} y={H - 8} textAnchor="middle" fontSize="10" fill="#94a3b8">{d.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function money(paise: number) { return formatINR(paise); }
