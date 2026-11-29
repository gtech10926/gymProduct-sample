"use client";
// Chart conventions: single series → brand violet, no legend (title names it);
// categorical → fixed slot order by entity (validated palette); thin marks, 4px rounded data-ends,
// recessive grid, hover tooltip on every chart, values always available as text (legend / table).
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"];
const BRAND = "#6a4ce2";
const GRID = "#eceef3";
const TICK = { fill: "#6b7489", fontSize: 11.5 };

type TipProps = { active?: boolean; payload?: Array<{ value: number; payload: Record<string, unknown> }>; fmt: (v: number) => string; label: (p: Record<string, unknown>) => string };
function Tip({ active, payload, fmt, label }: TipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tip">
      <span style={{ opacity: 0.75 }}>{label(payload[0].payload)}</span>
      <b className="num">{fmt(payload[0].value)}</b>
    </div>
  );
}

export function BarSeries<T extends Record<string, unknown>>({
  data,
  x,
  y,
  xFmt,
  yFmt,
  tipLabel,
  height = 220,
  highlightLast,
}: {
  data: T[];
  x: keyof T & string;
  y: keyof T & string;
  xFmt: (v: string) => string;
  yFmt: (v: number) => string;
  tipLabel?: (p: T) => string;
  height?: number;
  highlightLast?: boolean;
}) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -8, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey={x as string} tickFormatter={xFmt} tick={TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tickFormatter={(v) => yFmt(Number(v))} tick={TICK} axisLine={false} tickLine={false} width={56} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: "rgba(106,76,226,0.06)" }}
            content={(p) => <Tip {...(p as unknown as TipProps)} fmt={yFmt} label={(d) => (tipLabel ? tipLabel(d as T) : xFmt(String(d[x])))} />}
          />
          <Bar dataKey={y as string} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
            {data.map((_, i) => (
              <Cell key={i} fill={BRAND} fillOpacity={highlightLast && i !== data.length - 1 ? 0.55 : 1} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AreaSeries<T extends Record<string, unknown>>({
  data,
  x,
  y,
  xFmt,
  yFmt,
  height = 220,
}: {
  data: T[];
  x: keyof T & string;
  y: keyof T & string;
  xFmt: (v: string) => string;
  yFmt: (v: number) => string;
  height?: number;
}) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <defs>
            <linearGradient id="gfArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={BRAND} stopOpacity={0.22} />
              <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey={x as string} tickFormatter={xFmt} tick={TICK} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={(v) => yFmt(Number(v))} tick={TICK} axisLine={false} tickLine={false} width={60} />
          <Tooltip
            cursor={{ stroke: "#c9c0f5", strokeWidth: 1 }}
            content={(p) => <Tip {...(p as unknown as TipProps)} fmt={yFmt} label={(d) => xFmt(String(d[x]))} />}
          />
          <Area type="monotone" dataKey={y as string} stroke={BRAND} strokeWidth={2} fill="url(#gfArea)" activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Donut({ data, total, centerLabel }: { data: { name: string; value: number; color: string }[]; total: number; centerLabel: string }) {
  return (
    <div className="row" style={{ gap: 20, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ width: 170, height: 170, position: "relative", flex: "none" }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={56} outerRadius={80} paddingAngle={1.5} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            <Tooltip
              content={(p) => {
                const pl = (p as unknown as { active?: boolean; payload?: Array<{ name: string; value: number }> });
                if (!pl.active || !pl.payload?.length) return null;
                const it = pl.payload[0];
                return (
                  <div className="chart-tip">
                    <span style={{ opacity: 0.75 }}>{it.name}</span>
                    <b className="num">{it.value} members · {total ? Math.round((it.value / total) * 100) : 0}%</b>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none", textAlign: "center" }}>
          <div>
            <div className="num" style={{ fontSize: 24, fontWeight: 750 }}>{total}</div>
            <div className="xs muted">{centerLabel}</div>
          </div>
        </div>
      </div>
      <div className="legend grow" style={{ minWidth: 160 }}>
        {data.map((d) => (
          <div className="legend-item" key={d.name}>
            <i style={{ background: d.color }} />
            <span>{d.name}</span>
            <span className="v">
              {d.value} <span className="muted" style={{ fontWeight: 500 }}>· {total ? Math.round((d.value / total) * 100) : 0}%</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
