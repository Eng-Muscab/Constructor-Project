import React from "react";
import { Link } from "react-router-dom";
import { RefreshCw, type LucideIcon } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money, MonthFigure } from "../lib/constructionFigures";
import { useT } from "../lib/i18n";
import SearchSelect from "./SearchSelect";
import "../styles/construction-overview.css";

type Tone = "primary" | "teal" | "orange" | "secondary";

export type Figure = { label: string; value: string; note: string; icon?: LucideIcon; tone?: Tone };

/** One white card with figures side by side. With a title it gets a coloured heading; without one each figure has its own icon. */
export function FigurePanel({ title, icon: PanelIcon, tone = "primary", figures }: { title?: string; icon?: LucideIcon; tone?: Tone; figures: Figure[] }) {
    const { tr } = useT();
    if (!figures.length) return null;
    return (
        <section className={`ov-panel ov-tone--${tone}`}>
            {title && <header>{PanelIcon && <span className="ov-panel__icon"><PanelIcon size={20} /></span>}<h5>{tr(title)}</h5></header>}
            <div className="ov-panel__figures">
                {figures.map(({ label, value, note, icon: FigureIcon, tone: figureTone }) => (
                    <div key={label} className={figureTone ? `ov-tone--${figureTone}` : ""}>
                        {FigureIcon && <span className="ov-panel__icon"><FigureIcon size={20} /></span>}
                        <div><p>{tr(label)}</p><strong title={value}>{value}</strong><small>{note}</small></div>
                    </div>
                ))}
            </div>
        </section>
    );
}

/** Every module with its number of records, in one card. Each one opens its page. */
export function CountStrip({ counts }: { counts: { key: string; label: string; value: string; to: string; icon: LucideIcon; tone: Tone }[] }) {
    const { tr } = useT();
    if (!counts.length) return null;
    return (
        <nav className="ov-strip" aria-label="Records">
            {counts.map(({ key, label, value, to, icon: CountIcon, tone }) => (
                <Link key={key} to={to} className={`ov-tone--${tone}`}>
                    <span className="ov-panel__icon"><CountIcon size={20} /></span>
                    <strong>{value}</strong>
                    <span>{tr(label)}</span>
                </Link>
            ))}
        </nav>
    );
}

export function OverviewCard({ icon: CardIcon, title, note, link, className = "", children }: { icon: LucideIcon; title: string; note?: string; link?: { to: string; label?: string }; className?: string; children: React.ReactNode }) {
    const { tr } = useT();
    return (
        <section className={`ov-card ${className}`}>
            <header>
                <span className="ov-card__icon"><CardIcon size={16} /></span>
                <h5>{tr(title)}{note && <small>{note}</small>}</h5>
                {link && <Link to={link.to}>{tr(link.label || "View all")}</Link>}
            </header>
            <div className="ov-card__body">{children}</div>
        </section>
    );
}

export const EmptyNote = ({ children }: { children: string }) => {
    const { tr } = useT();
    return <p className="ov-empty">{tr(children)}</p>;
};

export function OverviewLoading() {
    return (
        <div className="ov-grid" role="status" aria-label="Loading">
            {[3, 3, 3, 3, 8, 4, 6, 6].map((span, index) => <div key={index} className={`ov-skeleton ov-span-${span}`} />)}
        </div>
    );
}

export function OverviewErrors({ errors, onRetry }: { errors: string[]; onRetry: () => void }) {
    if (!errors.length) return null;
    return (
        <div className="ov-errors" role="alert">
            <span>Could not load: {errors.join(", ")}. The other figures are correct.</span>
            <button type="button" className="btn btn-light" onClick={onRetry}><RefreshCw size={14} /> Try again</button>
        </div>
    );
}

/** Shown only when records use more than one currency. */
export function CurrencySelect({ currencies, value, onChange }: { currencies: string[]; value: string; onChange: (currency: string) => void }) {
    if (currencies.length < 2) return null;
    return (
        <div className="ov-currency">
            <SearchSelect value={value} onChange={onChange} placeholder="Currency"
                choices={currencies.map((currency) => ({ value: currency, label: currency, image: ["USD", "SOS", "EUR"].includes(currency) ? `/assets/img/currencies/${currency.toLowerCase()}.svg` : undefined }))} />
        </div>
    );
}

export type BarItem = { key: string; label: string; value: string; share: number; note?: string; danger?: boolean };

/** Labelled horizontal bars. `share` is the bar length as a percentage. */
export function BarRows({ items }: { items: BarItem[] }) {
    return (
        <ul className="ov-bars">
            {items.map((item) => (
                <li key={item.key} title={item.note ? `${item.label}: ${item.note}` : undefined}>
                    <div><span>{item.label}</span><b>{item.value}</b></div>
                    <span className="ov-bars__track"><i className={item.danger ? "is-danger" : ""} style={{ width: `${Math.min(100, Math.max(item.share > 0 ? 1 : 0, item.share))}%` }} /></span>
                    {item.note && <small>{item.note}</small>}
                </li>
            ))}
        </ul>
    );
}

/** Each status keeps its colour whatever the other counts are. */
export const PROJECT_STATUSES = [
    { key: "active", color: "var(--ov-series-1)" },
    { key: "on_hold", color: "var(--ov-series-2)" },
    { key: "completed", color: "var(--ov-series-3)" },
    { key: "planning", color: "var(--ov-series-4)" },
    { key: "cancelled", color: "var(--ov-neutral)" },
];

export type Slice = { key: string; label: string; color: string; value: number };

/** Ring with the total in the middle and every part named beside its colour. */
export function DonutChart({ slices, total, caption, format = String }: { slices: Slice[]; total: string; caption: string; format?: (value: number) => string }) {
    const { tr } = useT();
    return (
        <div className="ov-donut">
            <div>
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie data={slices} dataKey="value" nameKey="label" innerRadius="68%" outerRadius="100%" startAngle={90} endAngle={-270} stroke="var(--ov-surface)" strokeWidth={2} isAnimationActive={false}>
                            {slices.map((slice) => <Cell key={slice.key} fill={slice.color} />)}
                        </Pie>
                        <Tooltip content={({ active, payload }) => active && payload?.length ? <div className="ov-tooltip"><span><i style={{ background: payload[0].payload.color }} />{payload[0].payload.label}<b>{format(payload[0].payload.value)}</b></span></div> : null} />
                    </PieChart>
                </ResponsiveContainer>
                <p><strong>{total}</strong><span>{tr(caption)}</span></p>
            </div>
            <ul>{slices.map((slice) => <li key={slice.key}><span><i style={{ background: slice.color }} />{slice.label}</span><b>{format(slice.value)}</b></li>)}</ul>
        </div>
    );
}

export type Series = { key: "approved" | "pending" | "revenue" | "expense"; label: string; color: string };

export const APPROVAL_SERIES: Series[] = [
    { key: "approved", label: "Approved", color: "var(--ov-series-1)" },
    { key: "pending", label: "Waiting for approval", color: "var(--ov-series-2)" },
];
export const REVENUE_SERIES: Series[] = [
    { key: "revenue", label: "Revenue", color: "var(--ov-series-3)" },
    { key: "expense", label: "Expenses", color: "var(--ov-series-2)" },
];

export const compact = (value: number) => Math.abs(value) >= 10_000 ? Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: Math.abs(value) >= 1_000_000 ? 2 : 1 }).format(value) : value.toLocaleString("en-US");

export function ChartTooltip({ title, rows, children }: { title: string; rows: { label: string; color?: string; value: string }[]; children?: React.ReactNode }) {
    return (
        <div className="ov-tooltip">
            <b>{title}</b>
            {rows.map((row) => <span key={row.label}>{row.color && <i style={{ background: row.color }} />}{row.label}<b>{row.value}</b></span>)}
            {children}
        </div>
    );
}

/** Months as columns side by side, columns on top of each other, or filled lines. */
export function MonthlyChart({ data, currency, series, look = "columns" }: { data: MonthFigure[]; currency: string; series: Series[]; look?: "columns" | "stacked" | "area" }) {
    const { tr } = useT();
    const sum = (key: Series["key"]) => data.reduce((total, month) => total + month[key], 0);
    if (!series.some(({ key }) => sum(key) > 0)) return <EmptyNote>Nothing recorded in this period.</EmptyNote>;

    const axes = <>
        <CartesianGrid stroke="var(--dp-border)" vertical={false} />
        <XAxis dataKey="month" padding={look === "area" ? { left: 20, right: 20 } : undefined} tickLine={false} axisLine={{ stroke: "var(--dp-border)" }} tick={{ fill: "var(--dp-body)", fontSize: 12 }} />
        <YAxis width={52} tickLine={false} axisLine={false} tickFormatter={compact} tick={{ fill: "var(--dp-body)", fontSize: 12 }} />
        <Tooltip cursor={look === "area" ? { stroke: "var(--dp-body)" } : { fill: "var(--dp-border)", opacity: 0.4 }} content={({ active, payload, label }) => active && payload?.length ? (
            <ChartTooltip title={String(label)} rows={series.map((item) => ({ label: tr(item.label), color: item.color, value: money(Number(payload[0].payload[item.key]), currency) }))} />
        ) : null} />
    </>;
    // A line needs two months.
    const area = look === "area" && data.length > 1;

    return (
        <>
            <ul className="ov-legend">
                {series.map(({ key, label, color }) => (
                    <li key={key}><span><i style={{ background: color }} />{tr(label)}</span><b>{money(sum(key), currency)}</b></li>
                ))}
            </ul>
            <div className="ov-chart">
                <ResponsiveContainer width="100%" height="100%">
                    {area ? <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <defs>{series.map(({ key, color }) => <linearGradient key={key} id={`ov-fill-${key}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={color} stopOpacity={0.28} /><stop offset="100%" stopColor={color} stopOpacity={0.02} />
                        </linearGradient>)}</defs>
                        {axes}
                        {series.map(({ key, label, color }) => <Area key={key} type="monotone" dataKey={key} name={label} stroke={color} strokeWidth={2} fill={`url(#ov-fill-${key})`} isAnimationActive={false}
                            dot={{ r: 4, fill: color, fillOpacity: 1, stroke: "var(--ov-surface)", strokeWidth: 2 }} activeDot={{ r: 6, fill: color, stroke: "var(--ov-surface)", strokeWidth: 2 }} />)}
                    </AreaChart> : <BarChart data={data} barGap={2} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                        {axes}
                        {series.map(({ key, label, color }) => <Bar key={key} dataKey={key} name={label} fill={color} stackId={look === "stacked" ? "all" : undefined} stroke={look === "stacked" ? "var(--ov-surface)" : undefined} strokeWidth={look === "stacked" ? 2 : 0}
                            maxBarSize={look === "stacked" ? 28 : 24} isAnimationActive={false} radius={[4, 4, 0, 0]} />)}
                    </BarChart>}
                </ResponsiveContainer>
            </div>
        </>
    );
}
