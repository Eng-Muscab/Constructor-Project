import { statusTone } from "../components/StatusBadge";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Icon, { type IconName } from "../components/Icon";
import ProjectBreakdown from "../components/ProjectBreakdown";
import ProjectEngineers from "../components/ProjectEngineers";
import { ProjectContracts } from "../components/ProjectBudget";
import ProjectExpenses from "../components/ProjectExpenses";
import { usePermission } from "../hooks/usePermission";
import RecordImages from "../components/RecordImages";
import EmployeeSalaries from "../components/EmployeeSalaries";
import { RecordFigures, RecordTable, type RecordAbout, type RecordKind } from "../components/RecordAbout";
import { currencySign, money, statusLabel } from "../lib/constructionFigures";
import { dateText, utcTime } from "../lib/dates";
import AppLoader from "../components/AppLoader";
import axiosInstance from "../utils/axios";
import "./construction-record-details.css";

type DetailField = { key: string; label: string; icon?: IconName };
type DetailTab = {
    label: string;
    icon: IconName;
    fields?: DetailField[];
    kind?: RecordKind | "images" | "breakdown" | "expenses" | "contracts" | "engineers";
};
type DetailRow = Record<string, unknown>;

const DETAIL_TABS: Record<string, DetailTab[]> = {
    employees: [
        { label: "Overview", icon: "users", fields: [{ key: "full_name", label: "Full name", icon: "user" }, { key: "phone", label: "Phone" }, { key: "department", label: "Department", icon: "building" }, { key: "title", label: "Title", icon: "award" }, { key: "hire_date", label: "Hire date", icon: "calendar" }, { key: "last_day", label: "Last day worked", icon: "calendar" }, { key: "salary_type", label: "Salary type", icon: "wallet" }, { key: "salary_amount", label: "Salary", icon: "wallet" }] },
        { label: "Salary Charges", icon: "receipt", kind: "salaries" },
        { label: "Salary Payments", icon: "wallet", kind: "payments" },
        { label: "Projects", icon: "building", kind: "projects" },
        { label: "Attendance", icon: "calendar", kind: "attendance" },
    ],
    customers: [
        { label: "Overview", icon: "users", fields: [{ key: "name", label: "Name", icon: "user" }, { key: "customer_type", label: "Customer type", icon: "tag" }, { key: "phone", label: "Phone" }, { key: "register_date", label: "Register date", icon: "calendar" }, { key: "contact_name", label: "Contact name", icon: "user" }, { key: "contact_phone", label: "Contact phone" }] },
        { label: "Projects", icon: "building", kind: "projects" },
        { label: "Payments", icon: "wallet", kind: "payments" },
    ],
    projects: [
        { label: "Overview", icon: "info", fields: [
            { key: "reference", label: "Project reference", icon: "hash" },
            { key: "name", label: "Project name", icon: "building" },
            { key: "building_type", label: "Building type", icon: "tag" },
            { key: "floors", label: "Floors", icon: "layers" },
            { key: "client_name", label: "Customer", icon: "user" },
            { key: "district", label: "District", icon: "map" },
            { key: "location", label: "Site location", icon: "mapPin" },
            { key: "status", label: "Status", icon: "flag" },
            { key: "manager_user_id", label: "Manager user ID", icon: "user" },
            { key: "description", label: "Description", icon: "file" },
        ] },
        { label: "Breakdown", icon: "layers", kind: "breakdown" },
        { label: "Engineers", icon: "users", kind: "engineers" },
        { label: "Expenses", icon: "receipt", kind: "expenses" },
        { label: "Contracts", icon: "briefcase", kind: "contracts" },
    ],
};

const IMAGES_TAB: DetailTab = { label: "Images", icon: "image", kind: "images" };

const TITLES: Record<string, string> = {
    employees: "Employee",
    customers: "Customer",
    projects: "Project",
};

const asRecord = (value: unknown): DetailRow | null =>
    value && typeof value === "object" && !Array.isArray(value) ? value as DetailRow : null;

const errorMessage = (error: unknown, fallback: string): string => {
    const data = asRecord(error);
    return typeof data?.message === "string" ? data.message : fallback;
};

const displayValue = (key: string, value: unknown): string => {
    if (value == null || value === "") return "—";
    if (key === "is_active") return value === true || value === 1 || value === "1" ? "Active" : "Inactive";
    if (key === "currency_code") return currencySign(value);
    if (key.endsWith("_date") || key === "last_day" || key === "created_at" || key === "updated_at") {
        return dateText(key.endsWith("_date") || key === "last_day" ? value : utcTime(String(value))) || String(value);
    }
    if (key === "salary_amount") return money(Number(value), "USD");
    if (key === "customer_type") return statusLabel(String(value));
    if (["contract_amount"].includes(key) || key === "default_unit_cost") return Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (["status", "approval_status", "salary_type"].includes(key)) return statusLabel(String(value));
    return String(value);
};

export default function ConstructionRecordDetails({ resource }: { resource: string }) {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [record, setRecord] = useState<DetailRow | null>(null);
    const [related, setRelated] = useState<RecordAbout | null>(null);
    const [activeTab, setActiveTab] = useState(0);
    const [breakdownVersion, setBreakdownVersion] = useState(0);
    const [loading, setLoading] = useState(true);
    const [relatedLoading, setRelatedLoading] = useState(true);
    const [error, setError] = useState("");
    const [relatedError, setRelatedError] = useState("");
    const { hasPermission } = usePermission();
    const seesSalaries = hasPermission("edit employees") || hasPermission("view payroll periods");
    const tabs = DETAIL_TABS[resource]
        // A project shows only its images here: its money is in the Breakdown tab.
        ? [...DETAIL_TABS[resource].filter(tab => (tab.kind !== "expenses" || hasPermission("view construction expenses"))
            // Company staff are paid through payroll; only those with attendance have projects and days.
            && (resource !== "employees" || !["projects", "attendance"].includes(tab.kind ?? "") || !!related?.attendance.length)
            && (!["salaries", "payments"].includes(tab.kind ?? "") || (resource === "customers" ? hasPermission("view revenues") : seesSalaries))), IMAGES_TAB]
        : [];
    const title = TITLES[resource] || "Record";
    const displayName = useMemo(() => {
        if (!record) return title;
        if (resource === "employees") return `${record.first_name ?? ""} ${record.last_name ?? ""}`.trim() || title;
        return String(record.name ?? title);
    }, [record, resource, title]);

    useEffect(() => {
        let current = true;
        setLoading(true);
        setRelatedLoading(true);
        setError("");
        setRelatedError("");
        setRecord(null);
        setRelated(null);
        setActiveTab(resource === "projects" ? 1 : 0); // projects open on their breakdown

        axiosInstance.get(`/construction/${resource}/${id}`)
            .then(response => {
                if (current) setRecord(response.data?.data ?? null);
            })
            .catch((requestError: unknown) => {
                if (current) setError(errorMessage(requestError, `Could not load ${title.toLowerCase()} details.`));
            })
            .finally(() => {
                if (current) setLoading(false);
            });

        axiosInstance.get(`/construction/${resource}/${id}/details`)
            .then(response => {
                if (current) setRelated(response.data.data);
            })
            .catch((requestError: unknown) => {
                if (current) setRelatedError(errorMessage(requestError, "Could not load related records."));
            })
            .finally(() => {
                if (current) setRelatedLoading(false);
            });

        return () => { current = false; };
    }, [id, resource, title]);

    // The breakdown can change the project's floors and contract amount.
    useEffect(() => {
        if (!breakdownVersion) return;
        let current = true;
        axiosInstance.get(`/construction/${resource}/${id}`)
            .then(response => { if (current && response.data?.data) setRecord(response.data.data); })
            .catch(() => undefined); // The details already on screen stay.
        return () => { current = false; };
    }, [breakdownVersion, id, resource]);

    if (!tabs.length) return <section className="construction-record-detail"><div role="alert" className="alert alert-danger">Unknown record type.</div></section>;

    const activeDetailTab = tabs[activeTab];
    // Names of the department and title, and the last day worked, come with the related records.
    const shown: DetailRow = { ...record, department: related?.department, title: related?.title, last_day: related?.last_day };
    const salary = Number(record?.salary_amount) > 0 ? `${money(Number(record?.salary_amount), "USD")} / ${{ daily: "day", weekly: "week", monthly: "month" }[String(record?.salary_type)] ?? "month"}` : "";
    const reloadRelated = () => void axiosInstance.get(`/construction/${resource}/${id}/details`)
        .then(response => setRelated(response.data.data))
        .catch((requestError: unknown) => setRelatedError(errorMessage(requestError, "Could not load related records.")));
    const statement = resource === "customers" ? "customers" : "employees";
    const canOpenStatement = resource !== "projects" && hasPermission("view reports") && (resource === "customers" ? hasPermission("view revenues") : seesSalaries);

    return <section className="construction-record-detail">
        <header className="construction-record-detail__heading">
            <div>
                <h1>{`${title} Details`}</h1>
                <p>{`Review ${title.toLowerCase()} information and records.`}</p>
            </div>
            <div className="construction-record-detail__actions">
                {canOpenStatement && <Link className="btn btn-primary" to={`/construction/reports?statement=${statement}&party=${id}`}><Icon name="receipt" size={15}/>{` ${title} Statement`}</Link>}
                <button type="button" className="btn btn-light" onClick={() => navigate(`/construction/${resource}`)}>
                    <Icon name="arrowLeft" size={15}/>{` Back to ${resource}`}
                </button>
            </div>
        </header>

        {loading ? <AppLoader full={false}/>
            : error ? <div role="alert" className="alert alert-danger">{error}</div>
                : record && <>
                    <section className="construction-record-detail__profile panel">
                        <div className="construction-record-detail__avatar">{record.image_url ? <img src={String(record.image_url)} alt=""/> : <Icon name={tabs[0].icon} size={22}/>}</div>
                        <div>
                            <h2>{displayName}</h2>
                            <p>{String(record.reference ?? record.employee_no ?? record.customer_code ?? record.code ?? `Record #${id}`)}</p>
                        </div>
                        {record.status != null && <span className={`status-pill ${{ success: "", danger: "inactive", warning: "pending", info: "pending" }[statusTone(String(record.status).replaceAll("_", " "))]}`}><i/>{String(record.status).replaceAll("_", " ")}</span>}
                    </section>

                    {relatedError && <div role="alert" className="alert alert-danger">{relatedError}</div>}
                    {resource !== "projects" && related && <RecordFigures about={related} resource={resource} salary={salary}/>}

                    <nav className="construction-record-detail__tabs" aria-label={`${title} details`}>
                        {tabs.map((tab, index) => <button key={tab.label} type="button" className={index === activeTab ? "active" : ""} aria-current={index === activeTab ? "page" : undefined} onClick={() => setActiveTab(index)}>
                            <Icon name={tab.icon} size={15}/>{tab.label}
                        </button>)}
                    </nav>

                    <section className="construction-record-detail__card panel">
                        <h3><Icon name={activeDetailTab.icon} size={17}/>{activeDetailTab.label}</h3>
                        {activeDetailTab.kind === "breakdown" && id ? <ProjectBreakdown projectId={id} onChange={() => setBreakdownVersion(version => version + 1)}/> : activeDetailTab.kind === "engineers" && id ? <ProjectEngineers projectId={id}/> : activeDetailTab.kind === "contracts" && id ? <ProjectContracts projectId={id} onChange={() => setBreakdownVersion(version => version + 1)}/> : activeDetailTab.kind === "expenses" && id ? <ProjectExpenses key={`${id}-${breakdownVersion}`} projectId={id}/> : activeDetailTab.kind === "images" && id ? <RecordImages key={`${resource}-${id}`} resource={resource} recordId={id} onPrimary={url => setRecord(current => current && { ...current, image_url: url })}/> : activeDetailTab.kind
                            ? relatedLoading ? <AppLoader size="table"/> : related && record && resource === "employees" && (activeDetailTab.kind === "salaries" || activeDetailTab.kind === "payments") ? <EmployeeSalaries key={activeDetailTab.kind} list={activeDetailTab.kind} about={related} onChange={reloadRelated}
                                employee={{ id: String(id), name: displayName, status: String(record.status), salary_type: record.salary_type as string | null, salary_amount: record.salary_amount as string | null }}/> : related && <RecordTable kind={activeDetailTab.kind as RecordKind} about={related} resource={resource}/>
                            : <dl>
                                {(activeDetailTab.fields ?? []).filter(field => (field.key !== "last_day" || related?.last_day) && (field.key in shown || !["salary_type", "salary_amount"].includes(field.key))).map(field => <div key={field.key}>
                                    <dt>{field.icon && <Icon name={field.icon} size={14}/>}{field.label}</dt>
                                    <dd>{displayValue(field.key, shown[field.key])}</dd>
                                </div>)}
                                {activeTab === 0 && <>
                                    <div><dt><Icon name="calendar" size={14}/>Created</dt><dd>{displayValue("created_at", record.created_at)}</dd></div>
                                    <div><dt><Icon name="clock" size={14}/>Last updated</dt><dd>{displayValue("updated_at", record.updated_at)}</dd></div>
                                </>}
                            </dl>}
                    </section>
                </>}
    </section>;
}
