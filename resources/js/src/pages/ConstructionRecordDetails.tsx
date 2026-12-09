import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Icon from "../components/Icon";
import axiosInstance from "../utils/axios";
import "./construction-record-details.css";

type DetailField = { key: string; label: string };
type RelatedKind = "images" | "invoices" | "payments" | "attendance";
type DetailTab = {
    label: string;
    icon: "building" | "users" | "file" | "calendar" | "store" | "wallet" | "image" | "receipt";
    fields?: DetailField[];
    kind?: RelatedKind;
};
type DetailRow = Record<string, unknown>;
type RelatedDetails = Record<RelatedKind, DetailRow[]>;

const EMPTY_RELATED: RelatedDetails = { images: [], invoices: [], payments: [], attendance: [] };

const DETAIL_TABS: Record<string, DetailTab[]> = {
    employees: [
        { label: "Overview", icon: "users", fields: [{ key: "employee_no", label: "Employee number" }, { key: "first_name", label: "First name" }, { key: "last_name", label: "Last name" }, { key: "status", label: "Status" }] },
        { label: "Employment", icon: "building", fields: [{ key: "department_id", label: "Department ID" }, { key: "position_id", label: "Position ID" }, { key: "hire_date", label: "Hire date" }, { key: "user_id", label: "Linked user ID" }] },
        { label: "Contact", icon: "file", fields: [{ key: "email", label: "Email" }, { key: "phone", label: "Phone" }, { key: "date_of_birth", label: "Date of birth" }] },
    ],
    customers: [
        { label: "Overview", icon: "users", fields: [{ key: "customer_code", label: "Customer code" }, { key: "name", label: "Customer name" }] },
        { label: "Contact", icon: "file", fields: [{ key: "contact_name", label: "Contact person" }, { key: "email", label: "Email" }, { key: "phone", label: "Phone" }] },
        { label: "Address & Tax", icon: "building", fields: [{ key: "address", label: "Address" }, { key: "tax_number", label: "Tax number" }] },
    ],
    suppliers: [
        { label: "Overview", icon: "store", fields: [{ key: "supplier_code", label: "Supplier code" }, { key: "name", label: "Supplier name" }] },
        { label: "Contact", icon: "file", fields: [{ key: "contact_name", label: "Contact person" }, { key: "email", label: "Email" }, { key: "phone", label: "Phone" }] },
        { label: "Address & Tax", icon: "building", fields: [{ key: "address", label: "Address" }, { key: "tax_number", label: "Tax number" }] },
    ],
    materials: [
        { label: "Overview", icon: "store", fields: [{ key: "code", label: "Material code" }, { key: "name", label: "Material name" }, { key: "unit", label: "Unit" }, { key: "material_category_id", label: "Category ID" }, { key: "is_active", label: "Status" }] },
        { label: "Stock & Pricing", icon: "wallet", fields: [{ key: "reorder_level", label: "Reorder level" }, { key: "default_unit_cost", label: "Default unit cost" }] },
    ],
    projects: [
        { label: "Overview", icon: "building", fields: [{ key: "reference", label: "Project reference" }, { key: "name", label: "Project name" }, { key: "client_name", label: "Client" }, { key: "location", label: "Location" }, { key: "status", label: "Status" }] },
        { label: "Schedule", icon: "calendar", fields: [{ key: "planned_start_date", label: "Planned start" }, { key: "planned_end_date", label: "Planned end" }] },
        { label: "Contract & Team", icon: "file", fields: [{ key: "contract_amount", label: "Contract amount" }, { key: "currency_code", label: "Currency" }, { key: "manager_user_id", label: "Manager user ID" }, { key: "description", label: "Description" }] },
    ],
};

const RELATED_TABS: DetailTab[] = [
    { label: "Images", icon: "image", kind: "images" },
    { label: "Invoices", icon: "receipt", kind: "invoices" },
    { label: "Payments", icon: "wallet", kind: "payments" },
];

const ATTENDANCE_TAB: DetailTab = { label: "Attendance", icon: "calendar", kind: "attendance" };

const TITLES: Record<string, string> = {
    employees: "Employee",
    customers: "Customer",
    suppliers: "Supplier",
    materials: "Material",
    projects: "Project",
};

const asRecord = (value: unknown): DetailRow | null =>
    value && typeof value === "object" && !Array.isArray(value) ? value as DetailRow : null;

const rowsFrom = (value: unknown): DetailRow[] | null => {
    if (!Array.isArray(value)) return null;
    const rows = value.map(asRecord);
    return rows.some(row => row === null) ? null : rows as DetailRow[];
};

const relatedFromResponse = (response: unknown): RelatedDetails | null => {
    const envelope = asRecord(asRecord(response)?.data);
    const data = asRecord(envelope?.data);
    if (!data) return null;

    const images = rowsFrom(data.images);
    const invoices = rowsFrom(data.invoices);
    const payments = rowsFrom(data.payments);
    const attendance = rowsFrom(data.attendance);
    if (!images || !invoices || !payments || !attendance) return null;

    return { images, invoices, payments, attendance };
};

const errorMessage = (error: unknown, fallback: string): string => {
    const data = asRecord(error);
    return typeof data?.message === "string" ? data.message : fallback;
};

const displayValue = (key: string, value: unknown): string => {
    if (value == null || value === "") return "—";
    if (key === "is_active") return value === true || value === 1 || value === "1" ? "Active" : "Inactive";
    if (key.endsWith("_date") || key === "created_at" || key === "updated_at") {
        const date = new Date(String(value));
        return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
    }
    if (key === "contract_amount" || key === "default_unit_cost") return Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (key === "status" || key === "approval_status") return String(value).replaceAll("_", " ");
    return String(value);
};

const amountValue = (amount: unknown, currency: unknown): string => {
    const numericAmount = Number(amount);
    const formatted = Number.isFinite(numericAmount) ? numericAmount.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(amount ?? "—");
    return `${currency ?? "USD"} ${formatted}`;
};

const rowValue = (row: DetailRow, key: string): string => displayValue(key, row[key]);

export default function ConstructionRecordDetails({ resource }: { resource: string }) {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [record, setRecord] = useState<DetailRow | null>(null);
    const [related, setRelated] = useState<RelatedDetails>(EMPTY_RELATED);
    const [activeTab, setActiveTab] = useState(0);
    const [loading, setLoading] = useState(true);
    const [relatedLoading, setRelatedLoading] = useState(true);
    const [error, setError] = useState("");
    const [relatedError, setRelatedError] = useState("");
    const tabs = DETAIL_TABS[resource]
        ? [...DETAIL_TABS[resource], ...(resource === "employees" ? [ATTENDANCE_TAB] : []), ...RELATED_TABS]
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
        setRelated(EMPTY_RELATED);
        setActiveTab(0);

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
                const data = relatedFromResponse(response);
                if (!data) throw new Error("The related record details response was invalid.");
                if (current) setRelated(data);
            })
            .catch((requestError: unknown) => {
                if (current) setRelatedError(errorMessage(requestError, "Could not load related records."));
            })
            .finally(() => {
                if (current) setRelatedLoading(false);
            });

        return () => { current = false; };
    }, [id, resource, title]);

    if (!tabs.length) return <section className="construction-record-detail"><div role="alert" className="alert alert-danger">Unknown record type.</div></section>;

    const renderRelatedTab = (tab: DetailTab) => {
        if (relatedLoading) return <div className="construction-record-detail__state">Loading {tab.label.toLowerCase()}…</div>;
        if (relatedError) return <div role="alert" className="alert alert-danger">{relatedError}</div>;

        if (tab.kind === "images") {
            return related.images.length
                ? <div className="construction-record-detail__image-grid">
                    {related.images.map(image => <figure key={String(image.id)}>
                        <img src={String(image.url ?? "")} alt={String(image.title ?? "Record image")} loading="lazy"/>
                        <figcaption>{String(image.title ?? "Image")}</figcaption>
                    </figure>)}
                </div>
                : <p className="construction-record-detail__empty">No images are attached to this record.</p>;
        }

        if (tab.kind === "invoices") {
            return related.invoices.length
                ? <div className="construction-record-detail__table-wrap"><table>
                    <thead><tr><th>Invoice</th><th>Supplier invoice</th><th>Supplier</th><th>Date</th><th>Total</th><th>Status</th></tr></thead>
                    <tbody>{related.invoices.map(invoice => <tr key={String(invoice.id)}>
                        <td>{rowValue(invoice, "invoice_no")}</td><td>{rowValue(invoice, "supplier_invoice_no")}</td>
                        <td>{rowValue(invoice, "supplier_name")}</td><td>{rowValue(invoice, "invoice_date")}</td>
                        <td>{amountValue(invoice.total_amount, invoice.currency_code)}</td><td>{rowValue(invoice, "status")}</td>
                    </tr>)}</tbody>
                </table></div>
                : <p className="construction-record-detail__empty">No invoices are linked to this record.</p>;
        }

        if (tab.kind === "payments") {
            return related.payments.length
                ? <div className="construction-record-detail__table-wrap"><table>
                    <thead><tr><th>Payment</th><th>Date</th><th>Amount</th><th>Method</th><th>Status</th><th>Reference</th></tr></thead>
                    <tbody>{related.payments.map(payment => <tr key={String(payment.id)}>
                        <td>{rowValue(payment, "payment_no")}</td><td>{rowValue(payment, "payment_date")}</td>
                        <td>{amountValue(payment.amount, payment.currency_code)}</td><td>{rowValue(payment, "payment_method")}</td>
                        <td>{rowValue(payment, "status")}</td><td>{rowValue(payment, "reference")}</td>
                    </tr>)}</tbody>
                </table></div>
                : <p className="construction-record-detail__empty">No payments are linked to this record.</p>;
        }

        if (tab.kind === "attendance") {
            return related.attendance.length
                ? <div className="construction-record-detail__table-wrap"><table>
                    <thead><tr><th>Date</th><th>Project</th><th>Status</th><th>Regular hours</th><th>Overtime</th><th>Approval</th></tr></thead>
                    <tbody>{related.attendance.map(attendance => <tr key={String(attendance.id)}>
                        <td>{rowValue(attendance, "attendance_date")}</td><td>{rowValue(attendance, "project_name")}</td>
                        <td>{rowValue(attendance, "status")}</td><td>{rowValue(attendance, "regular_hours")}</td>
                        <td>{rowValue(attendance, "overtime_hours")}</td><td>{rowValue(attendance, "approval_status")}</td>
                    </tr>)}</tbody>
                </table></div>
                : <p className="construction-record-detail__empty">No attendance records are available for this employee.</p>;
        }

        return null;
    };

    const activeDetailTab = tabs[activeTab];

    return <section className="construction-record-detail">
        <header className="construction-record-detail__heading">
            <div>
                <h1>{title} Details</h1>
                <p>Review {title.toLowerCase()} information and records.</p>
            </div>
            <button type="button" className="btn btn-light" onClick={() => navigate(`/construction/${resource}`)}>
                <Icon name="arrowLeft" size={15}/> Back to {resource}
            </button>
        </header>

        {loading ? <div className="construction-record-detail__state">Loading {title.toLowerCase()} details…</div>
            : error ? <div role="alert" className="alert alert-danger">{error}</div>
                : record && <>
                    <section className="construction-record-detail__profile panel">
                        <div className="construction-record-detail__avatar"><Icon name={tabs[0].icon} size={22}/></div>
                        <div>
                            <h2>{displayName}</h2>
                            <p>{String(record.reference ?? record.employee_no ?? record.customer_code ?? record.supplier_code ?? record.code ?? `Record #${id}`)}</p>
                        </div>
                        {record.status != null && <span className={`status-pill ${record.status === "active" ? "" : "inactive"}`}><i/>{String(record.status).replaceAll("_", " ")}</span>}
                    </section>

                    <nav className="construction-record-detail__tabs" aria-label={`${title} details`}>
                        {tabs.map((tab, index) => <button key={tab.label} type="button" className={index === activeTab ? "active" : ""} aria-current={index === activeTab ? "page" : undefined} onClick={() => setActiveTab(index)}>
                            <Icon name={tab.icon} size={15}/>{tab.label}
                        </button>)}
                    </nav>

                    <section className="construction-record-detail__card panel">
                        <h3><Icon name={activeDetailTab.icon} size={17}/>{activeDetailTab.label}</h3>
                        {activeDetailTab.kind
                            ? renderRelatedTab(activeDetailTab)
                            : <dl>
                                {(activeDetailTab.fields ?? []).map(field => <div key={field.key}>
                                    <dt>{field.label}</dt>
                                    <dd>{displayValue(field.key, record[field.key])}</dd>
                                </div>)}
                                {activeTab === 0 && <>
                                    <div><dt>Created</dt><dd>{displayValue("created_at", record.created_at)}</dd></div>
                                    <div><dt>Last updated</dt><dd>{displayValue("updated_at", record.updated_at)}</dd></div>
                                </>}
                            </dl>}
                    </section>
                </>}
    </section>;
}
