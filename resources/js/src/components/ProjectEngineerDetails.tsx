import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePermission } from "../hooks/usePermission";
import { counted, money } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import Icon, { type IconName } from "./Icon";
import { Table } from "./RecordAbout";
import SiteReports from "./SiteReports";
import StatusBadge from "./StatusBadge";
import TableEntries from "./TableEntries";
import TablePages from "./TablePages";

type Work = { id: number; section: string; part: string | null; floor: string; quantity: string | null; unit_price: string | null; total: number; paid: number; left: number; status: string };
type Payment = { id: number; payment_no: string; payment_date: string; amount: number; payment_method: string | null; reference: string | null; who: string | null; for_workers: boolean };
type Worker = { id: number; name: string; phone: string | null; department: string | null; is_active: boolean | number; present: number; absent: number; day_pay?: string | null; earned?: number; paid?: number; balance?: number };
type Details = {
    engineer: { engineer_id: number; name: string; phone: string; sends_reports: boolean };
    currency_code: string; wages_visible: boolean;
    totals: { work: number; paid: number; left: number; paid_to_workers: number; owed_to_workers?: number };
    work: Work[]; payments: Payment[]; workers: Worker[]; days: { date: string; present: string[]; absent: string[] }[];
};
type View = "work" | "workers" | "days" | "reports" | "payments";

/** Everything about one contract engineer on this project. */
export default function ProjectEngineerDetails({ projectId, engineerId, onBack }: { projectId: string; engineerId: number; onBack: () => void }) {
    const { hasPermission } = usePermission();
    const [about, setAbout] = useState<Details | null>(null);
    const [error, setError] = useState("");
    const [view, setView] = useState<View>("work");
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);

    useEffect(() => {
        let current = true;
        axiosInstance.get(`/construction/projects/${projectId}/engineers/${engineerId}`)
            .then(({ data }) => { if (current) setAbout(data.data); })
            .catch(reason => { if (current) setError(apiError(reason)); });
        return () => { current = false; };
    }, [projectId, engineerId]);

    const back = <button type="button" className="btn btn-light" onClick={onBack}><Icon name="arrowLeft" size={15}/> All engineers</button>;
    if (error) return <div className="project-breakdown"><div className="project-breakdown__bar">{back}</div><div role="alert" className="alert alert-danger">{error}</div></div>;
    if (!about) return <AppLoader size="table"/>;

    const { engineer, totals } = about;
    const amount = (value: unknown) => money(Number(value ?? 0), about.currency_code);
    // A daily pay is always in US dollars.
    const pay = (value: unknown) => money(Number(value ?? 0), "USD");
    const figures: [string, string, string][] = [
        ["Work", amount(totals.work), counted(about.work.length, "work line")],
        ["Paid", amount(totals.paid), totals.paid_to_workers > 0 ? `${amount(totals.paid_to_workers)} of it to the workers` : "To the engineer"],
        ["Left to pay", amount(totals.left), totals.owed_to_workers ? `${pay(totals.owed_to_workers)} of it is owed to the workers` : "Of the work"],
        ["Workers", String(about.workers.filter(row => row.is_active).length), "Registered by the engineer"],
    ];
    const views: [View, string, IconName][] = [
        ["work", "Work", "building"], ["workers", "Workers", "users"], ["days", "Attendance", "calendar"],
        ...(hasPermission("view site reports") ? [["reports", "Reports & Photos", "image"]] as [View, string, IconName][] : []),
        ["payments", "Payments", "wallet"],
    ];
    const days = about.days.slice((page - 1) * perPage, page * perPage);
    const num = (value: ReactNode) => <td className="record-num">{value}</td>;

    return <div className="project-breakdown engineer-details">
        <div className="project-breakdown__bar">
            <div><h4>{engineer.name}</h4><p>{engineer.phone}</p></div>
            {back}
        </div>
        <div className="record-figures">{figures.map(([label, value, note]) => <div key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
        <nav className="module-tabs engineer-details__tabs" aria-label="About the engineer">
            {views.map(([key, label, icon]) => <button key={key} type="button" className={key === view ? "active" : ""} aria-pressed={key === view} onClick={() => setView(key)}><Icon name={icon} size={15}/><span>{label}</span></button>)}
        </nav>

        {view === "work" && <Table heads={[["Section"], ["Part"], ["Floor"], ["m²", true], ["Price per m²", true], ["Total", true], ["Paid", true], ["Left to pay", true], ["Status"]]} empty="No work is given to this engineer yet. Add it in the Breakdown tab.">
            {about.work.map(row => <tr key={row.id}><td>{row.section}</td><td>{row.part ?? "—"}</td><td><b>{row.floor}</b></td>{num(row.quantity ? Number(row.quantity) : "—")}{num(row.unit_price ? amount(row.unit_price) : "—")}{num(<b>{amount(row.total)}</b>)}{num(amount(row.paid))}{num(amount(row.left))}<td><StatusBadge value={row.status.replace(/_/g, " ")}/></td></tr>)}
        </Table>}

        {view === "workers" && <>
            <Table heads={[["Name"], ["Phone"], ["Department"], ["Present", true], ["Absent", true], ...(about.wages_visible ? [["Daily pay", true], ["Earned", true], ["Paid", true], ["Balance", true]] as [string, boolean][] : [])]} empty="This engineer has not registered workers yet.">
                {about.workers.map(row => <tr key={row.id}><td><b>{row.name}</b>{!row.is_active && <small className="record-sub">Inactive</small>}</td><td>{row.phone || "—"}</td><td>{row.department || "—"}</td>{num(row.present)}{num(row.absent)}
                    {about.wages_visible && <>{num(row.day_pay ? pay(row.day_pay) : "Not set")}{num(pay(row.earned))}{num(pay(row.paid))}{num(<b>{pay(row.balance)}</b>)}</>}</tr>)}
            </Table>
            {about.wages_visible && about.workers.length > 0 && <p className="engineer-details__note"><span>Days and money are of this project only.</span> <Link to="/construction/weekly-salaries">Pay salaries</Link></p>}
        </>}

        {view === "days" && <>
            <Table heads={[["Date"], ["Present"], ["Absent"]]} empty="No attendance was taken on this project yet.">
                {days.map(day => <tr key={day.date}><td>{dateText(day.date)}</td><td><b>{day.present.length}</b><small className="record-sub">{day.present.join(", ")}</small></td><td><b>{day.absent.length}</b><small className="record-sub">{day.absent.join(", ")}</small></td></tr>)}
            </Table>
            {about.days.length > perPage && <div className="datatable-footer">
                <TableEntries page={page} perPage={perPage} total={about.days.length} onPerPage={value => { setPerPage(value); setPage(1); }}/>
                <TablePages page={page} pages={Math.ceil(about.days.length / perPage)} onPage={setPage}/>
            </div>}
        </>}

        {view === "reports" && <SiteReports projectId={projectId} engineerId={engineerId}/>}

        {view === "payments" && <Table heads={[["Payment"], ["Date"], ["Paid to"], ["Payment method"], ["Reference"], ["Who"], ["Amount", true]]} empty="Nothing is paid for this engineer's work yet.">
            {about.payments.map(row => <tr key={row.id}><td>{row.payment_no}</td><td>{dateText(row.payment_date)}</td><td>{row.for_workers ? "Salaries of the workers" : engineer.name}</td><td>{row.payment_method ?? "—"}</td><td>{row.reference || "—"}</td><td>{row.who ?? "—"}</td>{num(<b>{amount(row.amount)}</b>)}</tr>)}
        </Table>}
    </div>;
}
