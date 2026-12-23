import { MapPin } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compact, ChartTooltip, EmptyNote } from "./OverviewParts";
import { amountOf, counted, money, sumAmounts } from "../lib/constructionFigures";
import { useT } from "../lib/i18n";
import { ConstructionRecord } from "../services/constructionOverview";

export type RowPart = { label: string; color: string; amount: number };
export type ChartRow = { key: string; label: string; image?: string; icon?: boolean; value: string; bars: RowPart[][]; details: { label: string; color?: string; value: string }[]; note?: string };

const Mark = ({ row, rank }: { row: Pick<ChartRow, "image" | "icon">; rank: number }) => row.image
    ? <img className="ov-flag" src={row.image} alt="" />
    : <span className="ov-rank">{row.icon ? <MapPin size={16} /> : rank}</span>;

/** Horizontal bars. Each row has one or more bars, and a bar may be split into parts. Details show on hover or focus. */
export function RowChart({ rows, keys = [], empty = "Nothing recorded in this period." }: { rows: ChartRow[]; keys?: { label: string; color: string }[]; empty?: string }) {
    const { tr } = useT();
    if (!rows.length) return <EmptyNote>{empty}</EmptyNote>;
    const total = (bar: RowPart[]) => bar.reduce((sum, part) => sum + part.amount, 0);
    const largest = Math.max(1, ...rows.flatMap((row) => row.bars.map(total)));

    return (
        <>
            {keys.length > 1 && <ul className="ov-keys">{keys.map((key) => <li key={key.label}><i style={{ background: key.color }} />{tr(key.label)}</li>)}</ul>}
            <ul className="ov-rows">
                {rows.map((row, index) => (
                    <li key={row.key} tabIndex={0}>
                        <Mark row={row} rank={index + 1} />
                        <div>
                            <div className="ov-rows__name"><span>{row.label}</span><b>{row.value}</b></div>
                            {row.bars.map((bar, barIndex) => <div key={barIndex} className="ov-rows__bar">
                                {bar.filter((part) => part.amount > 0).map((part) => <i key={part.label} style={{ width: `${(part.amount / largest) * 100}%`, background: part.color }} />)}
                            </div>)}
                        </div>
                        <ChartTooltip title={row.label} rows={row.details}>{row.note && <small>{row.note}</small>}</ChartTooltip>
                    </li>
                ))}
            </ul>
        </>
    );
}

export type DistrictGroup = { key: string; label: string; flag?: string; projects: ConstructionRecord[] };

/** Soft column colours. The name under each column says which district it is, so the colours may repeat. */
const COLUMN_COLORS = ["#d6b064", "#7b9ff0", "#76b972", "#d06f75", "#9b87d9", "#5fb8b5", "#e09a63", "#c57fb4"];
const COLUMN_WIDTH = 84;
const LISTED = 6;

/** The district's picture with its name below it. */
const DistrictTick = ({ x = 0, y = 0, payload, flags }: { x?: number | string; y?: number | string; payload?: { value: string }; flags: Map<string, string | undefined> }) => {
    const name = payload?.value ?? "";
    const flag = flags.get(name);
    return (
        <g transform={`translate(${x},${y})`}>
            {flag
                ? <image href={flag} x={-24} y={2} width={48} height={32} preserveAspectRatio="xMidYMid slice" style={{ clipPath: "inset(0 round 5px)" }} />
                : <MapPin x={-11} y={7} size={22} color="var(--dp-body)" />}
            <text y={52} textAnchor="middle" fontSize={12} fill="var(--dp-title)">{name}</text>
        </g>
    );
};

/** One wide column per district with the contract value of its projects. Pointing at it lists the projects. */
export function DistrictColumns({ groups, currency }: { groups: DistrictGroup[]; currency: string }) {
    if (!groups.length) return <EmptyNote>No projects yet.</EmptyNote>;
    const data = groups.map((group) => ({
        label: group.label,
        projects: [...group.projects].sort((a, b) => amountOf(b.contract_amount) - amountOf(a.contract_amount)),
        value: sumAmounts(group.projects, "contract_amount"),
    })).sort((a, b) => b.value - a.value);

    const flags = new Map(groups.map((group) => [group.label, group.flag]));

    return (
        <div className="ov-columns">
            <div style={{ minWidth: data.length * COLUMN_WIDTH + 60 }}>
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 24, right: 8, left: 0, bottom: 0 }} barCategoryGap="18%">
                        <CartesianGrid stroke="var(--dp-border)" strokeDasharray="4 4" vertical={false} />
                        <XAxis dataKey="label" interval={0} tickLine={false} axisLine={false} height={62} tick={<DistrictTick flags={flags} />} />
                        <YAxis width={52} tickLine={false} axisLine={false} tickFormatter={compact} tick={{ fill: "var(--dp-body)", fontSize: 12 }} />
                        <Tooltip cursor={{ fill: "var(--dp-border)", opacity: 0.35 }} content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const { label, projects, value } = payload[0].payload as typeof data[number];
                            return <ChartTooltip title={`${label}: ${money(value, currency)}`} rows={projects.slice(0, LISTED).map((project) => ({ label: String(project.name), value: money(amountOf(project.contract_amount), currency) }))}>
                                {projects.length > LISTED && <small>{`+ ${counted(projects.length - LISTED, "more project")}`}</small>}
                            </ChartTooltip>;
                        }} />
                        <Bar dataKey="value" maxBarSize={80} radius={8} isAnimationActive={false}>
                            {data.map((row, index) => <Cell key={row.label} fill={COLUMN_COLORS[index % COLUMN_COLORS.length]} />)}
                            <LabelList dataKey="value" position="top" formatter={(value) => compact(Number(value))} fill="var(--dp-title)" fontSize={12} fontWeight={600} />
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
}
