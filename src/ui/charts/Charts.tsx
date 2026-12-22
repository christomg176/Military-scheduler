import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import { CHART_COLORS, IMBALANCE_COLORS, type ChartRow } from './chartModel';

/*
 * All Recharts usage lives in this module so the library is loaded only by the
 * pages that draw charts (they import it lazily). Axis text uses currentColor,
 * so the charts follow the light/dark theme of the surrounding element.
 */

const tick = { fill: 'currentColor', fontSize: 12 } as const;
const grid = { stroke: 'currentColor', strokeOpacity: 0.15 } as const;
const fmt = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('el-GR', { maximumFractionDigits: 1 }) : String(v ?? ''));

function Frame({ label, height, children }: { label: string; height: number; children: ReactNode }) {
  return (
    <figure aria-label={label} className="m-0 text-slate-500 dark:text-slate-400" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height }}>
        {children as React.ReactElement}
      </ResponsiveContainer>
    </figure>
  );
}

function ChartTooltip({ active, payload, label }: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      {label != null && <div className="mb-1 font-semibold">{String(label)}</div>}
      {payload
        .filter((p) => p.value != null)
        .map((p) => (
          <div key={String(p.dataKey ?? p.name)} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ background: (p.payload as { fill?: string })?.fill && p.dataKey === 'value' ? (p.payload as { fill: string }).fill : p.color }} aria-hidden />
            <span>{p.name}:</span>
            <span className="font-medium tabular-nums">{fmt(p.value)}</span>
          </div>
        ))}
    </div>
  );
}

/** One-line category label (Recharts would wrap long names onto a second line). */
function NameTick({ x, y, payload, max }: { x?: number | string; y?: number | string; payload?: { value: string }; max: number }) {
  const full = String(payload?.value ?? '');
  const text = full.length > max ? `${full.slice(0, max - 1)}…` : full;
  return (
    <text x={Number(x)} y={Number(y)} dy={4} textAnchor="end" fill="currentColor" fontSize={12}>
      {full !== text && <title>{full}</title>}
      {text}
    </text>
  );
}

/** "Τρί 22/12" → day name over date, so seven days fit side by side on a phone. */
function DayTick({ x, y, payload }: { x?: number | string; y?: number | string; payload?: { value: string } }) {
  const [day, ...rest] = String(payload?.value ?? '').split(' ');
  return (
    <text x={Number(x)} y={Number(y)} textAnchor="middle" fill="currentColor" fontSize={12}>
      <tspan x={Number(x)} dy={12}>{day}</tspan>
      {rest.length > 0 && <tspan x={Number(x)} dy={14}>{rest.join(' ')}</tspan>}
    </text>
  );
}

const nameAxis = (width: number) => ({ type: 'category' as const, dataKey: 'name', width, interval: 0 as const, tick: <NameTick max={Math.floor(width / 6.6)} /> });

const legendText = (value: string) => <span className="text-xs text-slate-600 dark:text-slate-300">{value}</span>;

/** Height for a horizontal bar chart with one row per item. */
const rowsHeight = (n: number) => Math.max(140, n * 26 + 50);

/**
 * One horizontal bar per soldier, coloured by imbalance. With `expected`, a
 * dark tick marks each soldier's fair share.
 */
export function SoldierBarChart({ data, metricLabel, showExpected, onSelect }: { data: ChartRow[]; metricLabel: string; showExpected?: boolean; onSelect?: (id: string) => void }) {
  return (
    <Frame label={`${metricLabel} ανά στρατιώτη`} height={rowsHeight(data.length)}>
      <ComposedChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }}>
        <CartesianGrid horizontal={false} {...grid} />
        <XAxis type="number" tick={tick} allowDecimals={false} />
        <YAxis {...nameAxis(150)} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', fillOpacity: 0.06 }} />
        <Bar dataKey="value" name={metricLabel} barSize={16} radius={[0, 4, 4, 0]} onClick={(d: { payload?: ChartRow }) => d.payload && onSelect?.(d.payload.id)} cursor={onSelect ? 'pointer' : undefined}>
          {data.map((d) => (
            <Cell key={d.id} fill={d.fill ?? IMBALANCE_COLORS[d.tone ?? 'none']} />
          ))}
        </Bar>
        {showExpected && <Line dataKey="expected" name="Δίκαιο μερίδιο" stroke="none" isAnimationActive={false} dot={{ r: 4, fill: CHART_COLORS.expected, stroke: '#fff', strokeWidth: 1 }} activeDot={false} legendType="circle" />}
        {showExpected && <Legend formatter={legendText} />}
      </ComposedChart>
    </Frame>
  );
}

/** Stacked horizontal bars: each soldier's duties split by category. */
export function CategoryStackChart({ data, categories }: { data: (Record<string, number | string> & { id: string; name: string })[]; categories: { name: string; color: string }[] }) {
  return (
    <Frame label="Κατανομή κατηγοριών ανά στρατιώτη" height={rowsHeight(data.length) + 30}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }}>
        <CartesianGrid horizontal={false} {...grid} />
        <XAxis type="number" tick={tick} allowDecimals={false} />
        <YAxis {...nameAxis(150)} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', fillOpacity: 0.06 }} />
        <Legend formatter={legendText} />
        {categories.map((c) => (
          <Bar key={c.name} dataKey={c.name} name={c.name} stackId="cat" fill={c.color} barSize={16} />
        ))}
      </BarChart>
    </Frame>
  );
}

/** Totals per category, in the duty colours. */
export function CategoryTotalsChart({ data }: { data: { name: string; color: string; count: number }[] }) {
  return (
    <Frame label="Υπηρεσίες ανά κατηγορία" height={rowsHeight(data.length)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 8 }}>
        <CartesianGrid horizontal={false} {...grid} />
        <XAxis type="number" tick={tick} allowDecimals={false} />
        <YAxis {...nameAxis(130)} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', fillOpacity: 0.06 }} />
        <Bar dataKey="count" name="Υπηρεσίες" barSize={16} radius={[0, 4, 4, 0]}>
          {data.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
        </Bar>
      </BarChart>
    </Frame>
  );
}

/** Load over time: all duties plus the demanding kinds. */
export function TrendChart({ data }: { data: { label: string; total: number; difficult: number; night: number; weekend: number }[] }) {
  return (
    <Frame label="Φόρτος στη διάρκεια της περιόδου" height={260}>
      <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -16 }}>
        <CartesianGrid vertical={false} {...grid} />
        <XAxis dataKey="label" tick={tick} />
        <YAxis tick={tick} allowDecimals={false} />
        <Tooltip content={<ChartTooltip />} />
        <Legend formatter={legendText} />
        <Line type="monotone" dataKey="total" name="Σύνολο" stroke={CHART_COLORS.total} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="difficult" name="Δύσκολες" stroke={CHART_COLORS.difficult} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="night" name="Νυχτερινές" stroke={CHART_COLORS.night} strokeWidth={2} dot={false} />
        <Line type="monotone" dataKey="weekend" name="Σαββατοκύριακα" stroke={CHART_COLORS.weekend} strokeWidth={2} dot={false} />
      </LineChart>
    </Frame>
  );
}

/** Histogram of rest between consecutive duties; short rest in red. */
export function RestChart({ data, height = 240 }: { data: { label: string; count: number }[]; height?: number }) {
  return (
    <Frame label="Ανάπαυση μεταξύ υπηρεσιών" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -16 }}>
        <CartesianGrid vertical={false} {...grid} />
        <XAxis dataKey="label" tick={tick} interval={0} />
        <YAxis tick={tick} allowDecimals={false} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', fillOpacity: 0.06 }} />
        <Bar dataKey="count" name="Διαστήματα" radius={[4, 4, 0, 0]}>
          {data.map((d, i) => (
            <Cell key={d.label} fill={i === 0 ? IMBALANCE_COLORS.high : CHART_COLORS.total} />
          ))}
        </Bar>
      </BarChart>
    </Frame>
  );
}

/** Required vs assigned positions per day (dashboard). */
export function CoverageChart({ data }: { data: { label: string; required: number; assigned: number }[] }) {
  return (
    <Frame label="Κάλυψη θέσεων ανά ημέρα" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: -20 }}>
        <CartesianGrid vertical={false} {...grid} />
        <XAxis dataKey="label" tick={<DayTick />} interval={0} height={36} />
        <YAxis tick={tick} allowDecimals={false} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', fillOpacity: 0.06 }} />
        <Legend formatter={legendText} />
        <Bar dataKey="required" name="Απαιτούμενες" fill={CHART_COLORS.muted} radius={[4, 4, 0, 0]} />
        <Bar dataKey="assigned" name="Καλυμμένες" fill={CHART_COLORS.total} radius={[4, 4, 0, 0]} />
      </BarChart>
    </Frame>
  );
}

/** A soldier's monthly duties next to the unit average (soldier page). */
export function MonthlyChart({ data }: { data: { label: string; total: number; difficult: number; night: number; unitAverage: number }[] }) {
  return (
    <Frame label="Υπηρεσίες ανά μήνα" height={240}>
      <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -20 }}>
        <CartesianGrid vertical={false} {...grid} />
        <XAxis dataKey="label" tick={tick} />
        <YAxis tick={tick} allowDecimals={false} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'currentColor', fillOpacity: 0.06 }} />
        <Legend formatter={legendText} />
        <Bar dataKey="total" name="Υπηρεσίες" fill={CHART_COLORS.total} radius={[4, 4, 0, 0]} />
        <Bar dataKey="difficult" name="Δύσκολες" fill={CHART_COLORS.difficult} radius={[4, 4, 0, 0]} />
        <Bar dataKey="night" name="Νυχτερινές" fill={CHART_COLORS.night} radius={[4, 4, 0, 0]} />
        <Line type="monotone" dataKey="unitAverage" name="Μ.Ο. μονάδας" stroke={CHART_COLORS.expected} strokeWidth={2} strokeDasharray="5 3" dot={{ r: 3 }} />
      </ComposedChart>
    </Frame>
  );
}

