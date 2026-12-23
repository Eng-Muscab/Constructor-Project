import { useEffect, useMemo, useState } from "react";
import { ChartColumn, ChartNoAxesCombined, FolderKanban, HandCoins, MapPin, MapPinned, Tags, Trophy } from "lucide-react";
import DatePicker, { isoDate } from "../components/DatePicker";
import { ChartRow, DistrictColumns, DistrictGroup, RowChart } from "../components/DistrictCharts";
import { APPROVAL_SERIES, compact, CurrencySelect, DonutChart, EmptyNote, MonthlyChart, OverviewCard, OverviewErrors, OverviewLoading, PROJECT_STATUSES, REVENUE_SERIES, Slice } from "../components/OverviewParts";
import DateTimeNow from "../components/DateTimeNow";
import PageHead from "../components/PageHead";
import SearchSelect from "../components/SearchSelect";
import { useConstructionOverview } from "../hooks/useConstructionOverview";
import { amountOf, counted, currencyOf, expenseGroup, money, monthlyFigures, statusLabel, sumAmounts } from "../lib/constructionFigures";
import { ConstructionRecord, ConstructionResourceKey } from "../services/constructionOverview";
import axiosInstance from "../utils/axios";

const RESOURCES: ConstructionResourceKey[] = ["projects", "expenses", "revenues", "categories"];
const PERIODS = [
    { value: "1", label: "This month" },
    { value: "3", label: "Last 3 months" },
    { value: "6", label: "Last 6 months" },
    { value: "12", label: "Last 12 months" },
    { value: "year", label: "This year" },
    { value: "custom", label: "Custom dates" },
];
const TOP = 6;
const NO_DISTRICT = "No district";
const NO_PROJECT = "No project";
const [REVENUE, EXPENSE] = REVENUE_SERIES;

const periodDates = (period: string, from: string, to: string) => {
    const now = new Date();
    const today = isoDate(now);
    if (period === "custom") return { start: from || `${now.getFullYear()}-01-01`, end: to || today };
    if (period === "year") return { start: `${now.getFullYear()}-01-01`, end: today };
    return { start: isoDate(new Date(now.getFullYear(), now.getMonth() - Number(period) + 1, 1)), end: today };
};

type Entry = { label: string; revenue: number; expense: number };

const districtOf = (project?: ConstructionRecord) => project ? String(project.district || NO_DISTRICT) : NO_PROJECT;

/** Adds up what was received and spent under each name, largest first. */
const moneyBy = (received: ConstructionRecord[], spent: ConstructionRecord[], nameOf: (row: ConstructionRecord) => string): Entry[] => {
    const totals = new Map<string, Entry>();
    const add = (rows: ConstructionRecord[], key: "revenue" | "expense") => rows.forEach((row) => {
        const label = nameOf(row);
        const entry = totals.get(label) || { label, revenue: 0, expense: 0 };
        entry[key] += amountOf(row.amount);
        totals.set(label, entry);
    });
    add(received, "revenue");
    add(spent, "expense");
    return [...totals.values()].sort((a, b) => (b.revenue + b.expense) - (a.revenue + a.expense));
};

/** The largest entries; everything after them is added together as "Other". */
const withOther = (entries: Entry[], top: number): Entry[] => {
    if (entries.length <= top + 1) return entries;
    const rest = entries.slice(top);
    return [...entries.slice(0, top), { label: `Other (${rest.length})`, revenue: rest.reduce((sum, row) => sum + row.revenue, 0), expense: rest.reduce((sum, row) => sum + row.expense, 0) }];
};

export default function ConstructionAnalysis() {
    const { loading, refresh, resource, projects, expenses, revenues, errors, currencies, currency, setCurrency } = useConstructionOverview(RESOURCES);
    const [period, setPeriod] = useState("6");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [projectId, setProjectId] = useState("");
    const [district, setDistrict] = useState("");
    const [flags, setFlags] = useState<Record<string, string>>({});
    const { start, end } = periodDates(period, from, to);

    // The charts work without the pictures, so a failed load only leaves them out.
    useEffect(() => {
        axiosInstance.get("/construction/districts")
            .then(({ data }) => setFlags(Object.fromEntries((data?.data ?? []).map((row: { name: string; flag: string }) => [row.name, row.flag]))))
            .catch(() => undefined);
    }, []);

    const show = (key: ConstructionResourceKey) => resource(key).allowed && !resource(key).error;
    const showProjects = show("projects");
    const showExpenses = show("expenses");
    const showRevenues = show("revenues");
    const showCategories = showExpenses && show("categories");
    const categoryRows = resource("categories").rows;

    const districtNames = useMemo(() => [...new Set(projects.map(districtOf))].sort((a, b) => Number(a === NO_DISTRICT) - Number(b === NO_DISTRICT) || a.localeCompare(b)), [projects]);
    const districtProjects = useMemo(() => projects.filter((row) => !district || districtOf(row) === district), [projects, district]);
    const chooseDistrict = (value: string) => {
        setDistrict(value);
        if (value && projectId && districtOf(projects.find((row) => String(row.id) === projectId)) !== value) setProjectId("");
    };

    const data = useMemo(() => {
        const projectsById = new Map(projects.map((row) => [Number(row.id), row]));
        const projectOf = (row: ConstructionRecord) => projectsById.get(Number(row.project_id));
        const inPeriod = (rows: ConstructionRecord[], dateKey: "expense_date" | "revenue_date") => rows.filter((row) => {
            const date = String(row[dateKey] || "").slice(0, 10);
            return (!projectId || String(row.project_id) === projectId) && (!district || districtOf(projectOf(row)) === district)
                && currencyOf(row) === currency && date >= start && date <= end;
        });
        const spent = inPeriod(expenses, "expense_date").filter((row) => expenseGroup(row) !== "rejected");
        const received = inPeriod(revenues, "revenue_date");

        const moneyRow = ({ label, revenue, expense }: Entry, isDistrict: boolean): ChartRow => {
            const parts = [showRevenues && { ...REVENUE, amount: revenue }, showExpenses && { ...EXPENSE, amount: expense }].filter((part) => !!part);
            return {
                key: label, label, image: isDistrict ? flags[label] : undefined, icon: isDistrict,
                value: parts.map((part) => compact(Math.round(part.amount))).join(" / "),
                bars: parts.map((part) => [part]),
                details: parts.map((part) => ({ label: part.label, color: part.color, value: money(part.amount, currency) })),
            };
        };

        const shownProjects = districtProjects.filter((row) => !projectId || String(row.id) === projectId);
        const byDistrict = new Map<string, ConstructionRecord[]>();
        shownProjects.forEach((row) => byDistrict.set(districtOf(row), [...(byDistrict.get(districtOf(row)) || []), row]));
        // Projects without a district come last.
        const districts = [...byDistrict].sort(([a, first], [b, second]) => Number(a === NO_DISTRICT) - Number(b === NO_DISTRICT) || second.length - first.length || a.localeCompare(b));
        const contracts = shownProjects.filter((row) => currencyOf(row) === currency && row.status !== "cancelled" && amountOf(row.contract_amount) > 0);

        const categoryNames = new Map(categoryRows.map((row) => [Number(row.id), String(row.name)]));
        const categories = withOther(moneyBy([], spent, (row) => categoryNames.get(Number(row.expense_category_id)) || "No category"), 4);

        return {
            months: monthlyFigures(spent, received, start, end),
            spentTotal: categories.reduce((sum, row) => sum + row.expense, 0),
            categories: categories.map((row, index): Slice => ({ key: row.label, label: row.label, value: row.expense, color: index < 4 ? `var(--ov-series-${index + 1})` : "var(--ov-neutral)" })),
            districtCounts: districts.map(([label, rows]): ChartRow => {
                const parts = PROJECT_STATUSES.map((status) => ({ label: statusLabel(status.key), color: status.color, amount: rows.filter((row) => row.status === status.key).length }));
                return {
                    key: label, label, image: flags[label], icon: true, value: counted(rows.length, "project"), bars: [parts],
                    details: parts.filter((part) => part.amount > 0).map((part) => ({ label: part.label, color: part.color, value: String(part.amount) })),
                    note: rows.slice(0, 4).map((row) => row.name).join(", ") + (rows.length > 4 ? ` + ${rows.length - 4}` : ""),
                };
            }),
            districtMoney: withOther(moneyBy(received, spent, (row) => districtOf(projectOf(row))), 8).map((row) => moneyRow(row, true)),
            projectMoney: moneyBy(received.filter(projectOf), spent.filter(projectOf), (row) => String(projectOf(row)?.name)).slice(0, TOP).map((row) => moneyRow(row, false)),
            districtGroups: districts.map(([label]): DistrictGroup => ({ key: label, label, flag: flags[label], projects: contracts.filter((row) => districtOf(row) === label) })).filter((group) => group.projects.length > 0),
            contractNote: `${counted(contracts.length, "project")} · ${money(sumAmounts(contracts, "contract_amount"), currency)}`,
            contracts: [...contracts].sort((a, b) => amountOf(b.contract_amount) - amountOf(a.contract_amount)).slice(0, TOP).map((row): ChartRow => ({
                key: String(row.id), label: String(row.name), value: money(amountOf(row.contract_amount), currency),
                bars: [[{ label: "Contract value", color: "var(--ov-series-1)", amount: amountOf(row.contract_amount) }]],
                details: [{ label: "Contract value", value: money(amountOf(row.contract_amount), currency) }, { label: "District", value: districtOf(row) }, { label: "Status", value: statusLabel(row.status) }],
            })),
        };
    }, [projects, districtProjects, expenses, revenues, categoryRows, currency, projectId, district, flags, start, end, showRevenues, showExpenses]);

    const statusKeys = PROJECT_STATUSES.filter((status) => projects.some((row) => row.status === status.key)).map((status) => ({ label: statusLabel(status.key), color: status.color }));
    const moneyKeys = [...(showRevenues ? [REVENUE] : []), ...(showExpenses ? [EXPENSE] : [])];
    const moneyTitle = showRevenues && showExpenses ? "Revenue and Expenses" : showRevenues ? "Revenue" : "Expenses";
    const showMoney = moneyKeys.length > 0;
    // With one project selected, comparing projects says nothing.
    const compareProjects = showProjects && !projectId;

    return (
        <div className="ov-page">
            <PageHead title="Analysis" description="Revenue, expenses, projects and districts in charts" onRefresh={() => void refresh()} beforeTools={<DateTimeNow />} />
            <OverviewErrors errors={errors} onRetry={() => void refresh()} />

            <div className="ov-filters">
                <div className="field"><span>Period</span><SearchSelect value={period} onChange={setPeriod} choices={PERIODS} /></div>
                {period === "custom" && <>
                    <div className="field"><span>From</span><DatePicker value={from} max={to || undefined} onChange={setFrom} placeholder="Start date" ariaLabel="From" /></div>
                    <div className="field"><span>To</span><DatePicker value={to} min={from || undefined} onChange={setTo} placeholder="End date" ariaLabel="To" /></div>
                </>}
                {showProjects && <>
                    <div className="field"><span>District</span><SearchSelect value={district} onChange={chooseDistrict} placeholder="All districts"
                        choices={[{ value: "", label: "All districts" }, ...districtNames.map((name) => ({ value: name, label: name, image: flags[name] }))]} /></div>
                    <div className="field is-wide"><span>Project</span><SearchSelect value={projectId} onChange={setProjectId} placeholder="All projects"
                        choices={[{ value: "", label: "All projects" }, ...districtProjects.map((row) => ({ value: String(row.id), label: String(row.name), hint: row.reference }))]} /></div>
                </>}
                {currencies.length > 1 && <div className="field"><span>Currency</span><CurrencySelect currencies={currencies} value={currency} onChange={setCurrency} /></div>}
            </div>

            {loading ? <OverviewLoading /> : <div className="ov-grid">
                {showMoney && <OverviewCard className={showCategories ? "ov-span-8" : "ov-span-12"} icon={ChartNoAxesCombined} title={`${moneyTitle} by Month`}>
                    <MonthlyChart data={data.months} currency={currency} series={moneyKeys} look="area" />
                </OverviewCard>}
                {showCategories && <OverviewCard className="ov-span-4" icon={Tags} title="Expenses by Category">
                    {data.spentTotal > 0 ? <DonutChart slices={data.categories} total={compact(Math.round(data.spentTotal))} caption={currency} format={(value) => money(value, currency)} /> : <EmptyNote>Nothing recorded in this period.</EmptyNote>}
                </OverviewCard>}
                {showProjects && <OverviewCard className="ov-span-12" icon={MapPinned} title="Districts and Their Projects (Contract Value)" note={data.contractNote}><DistrictColumns groups={data.districtGroups} currency={currency} /></OverviewCard>}
                {showProjects && <OverviewCard className={showMoney ? "ov-span-6" : "ov-span-12"} icon={MapPin} title="Projects by District"><RowChart rows={data.districtCounts} keys={statusKeys} empty="No projects yet." /></OverviewCard>}
                {showProjects && showMoney && <OverviewCard className="ov-span-6" icon={HandCoins} title={`${moneyTitle} by District`}><RowChart rows={data.districtMoney} keys={moneyKeys} /></OverviewCard>}
                {compareProjects && showMoney && <OverviewCard className="ov-span-6" icon={FolderKanban} title={`Top Projects by ${moneyTitle}`}><RowChart rows={data.projectMoney} keys={moneyKeys} /></OverviewCard>}
                {compareProjects && <OverviewCard className={showMoney ? "ov-span-6" : "ov-span-12"} icon={Trophy} title="Largest Contracts"><RowChart rows={data.contracts} empty="No projects yet." /></OverviewCard>}
                {showExpenses && <OverviewCard className="ov-span-12" icon={ChartColumn} title="Expense Approval by Month">
                    <MonthlyChart data={data.months} currency={currency} series={APPROVAL_SERIES} look="stacked" />
                </OverviewCard>}
            </div>}
        </div>
    );
}
