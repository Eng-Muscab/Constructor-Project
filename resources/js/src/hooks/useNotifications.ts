import { useCallback, useEffect, useState } from "react";
import axiosInstance from "../utils/axios";

export type NotificationCategory = "projects" | "finance" | "operations";
export type NotificationSeverity = "urgent" | "warning" | "info";

export type ErpNotification = {
    id: string;
    title: string;
    detail: string;
    category: NotificationCategory;
    severity: NotificationSeverity;
    time: string;
    link: string;
    unread: boolean;
};

const READ_STORAGE_KEY = "erp_read_notifications";
const SYNC_EVENT = "erp:notifications-updated";

const getReadIds = (): Set<string> => {
    try {
        const raw = localStorage.getItem(READ_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
        return new Set();
    }
};

const saveReadIds = (ids: Set<string>) => {
    try {
        localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(ids)));
        window.dispatchEvent(new Event(SYNC_EVENT));
    } catch {
        // Ignore storage errors
    }
};

const extractRows = (res: any): Record<string, any>[] => {
    const body = res?.data?.data ?? res?.data;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    return [];
};

export function useNotifications() {
    const [items, setItems] = useState<ErpNotification[]>([]);
    const [loading, setLoading] = useState(true);
    const [readIds, setReadIds] = useState<Set<string>>(getReadIds);

    const load = useCallback(async () => {
        setLoading(true);
        const [projRes, expRes, payRes] = await Promise.allSettled([
            axiosInstance.get("/construction/projects", { params: { per_page: 50 } }),
            axiosInstance.get("/construction/construction-expenses", { params: { per_page: 50 } }),
            axiosInstance.get("/construction/payroll-periods", { params: { per_page: 20 } }),
        ]);

        const built: Omit<ErpNotification, "unread">[] = [];
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (projRes.status === "fulfilled") {
            const projects = extractRows(projRes.value);
            for (const p of projects) {
                const status = String(p.status || "").toLowerCase();
                if (status === "completed" || status === "cancelled" || !p.planned_end_date) continue;
                const end = new Date(String(p.planned_end_date));
                if (Number.isNaN(end.getTime())) continue;
                end.setHours(0, 0, 0, 0);
                const diffDays = Math.round((end.getTime() - today.getTime()) / 86400000);

                if (diffDays < 0) {
                    built.push({
                        id: `proj-overdue-${p.id}`,
                        title: `Project Overdue: ${p.name}`,
                        detail: `${p.reference || "Project"} passed its planned end date (${String(p.planned_end_date).slice(0, 10)}) by ${Math.abs(diffDays)} day(s).`,
                        category: "projects",
                        severity: "urgent",
                        time: String(p.planned_end_date).slice(0, 10),
                        link: `/construction/projects/${p.id}`,
                    });
                } else if (diffDays <= 14) {
                    built.push({
                        id: `proj-due-${p.id}`,
                        title: `Project Ending Soon: ${p.name}`,
                        detail: `${p.reference || "Project"} is scheduled to finish in ${diffDays === 0 ? "today" : `${diffDays} day(s)`}. Review final milestones.`,
                        category: "projects",
                        severity: "warning",
                        time: diffDays === 0 ? "Today" : `In ${diffDays}d`,
                        link: `/construction/projects/${p.id}`,
                    });
                }
            }
        }

        if (expRes.status === "fulfilled") {
            const expenses = extractRows(expRes);
            const pending = expenses.filter((e) => String(e.status || "").toLowerCase() === "pending");
            if (pending.length > 0) {
                const total = pending.reduce((s, e) => s + Number(e.amount || 0), 0);
                built.push({
                    id: `exp-pending-${pending.length}`,
                    title: `${pending.length} Pending Expense Approval${pending.length > 1 ? "s" : ""}`,
                    detail: `$${total.toLocaleString(undefined, { minimumFractionDigits: 2 })} in construction expenses awaiting approval.`,
                    category: "finance",
                    severity: "warning",
                    time: "Action needed",
                    link: "/construction/construction-expenses",
                });
            }
        }

        if (payRes.status === "fulfilled") {
            const periods = extractRows(payRes);
            const drafts = periods.filter((p) => String(p.status || "").toLowerCase() === "draft");
            if (drafts.length > 0) {
                built.push({
                    id: `payroll-draft-${drafts[0].id}`,
                    title: `Draft Payroll Period: ${drafts[0].name}`,
                    detail: `${drafts.length} payroll period(s) still in draft status. Review and approve staff payments.`,
                    category: "finance",
                    severity: "info",
                    time: "This month",
                    link: "/construction/payroll-periods",
                });
            }
        }

        built.push({
            id: "erp-system-ready",
            title: "Construction ERP & Audit Active",
            detail: "Financial reports, project deadlines, and inventory logs are synced.",
            category: "operations",
            severity: "info",
            time: "Today",
            link: "/construction/reports",
        });

        const currentRead = getReadIds();
        setItems(built.map((n) => ({ ...n, unread: !currentRead.has(n.id) })));
        setLoading(false);
    }, []);

    useEffect(() => {
        load();
        const sync = () => setReadIds(getReadIds());
        window.addEventListener(SYNC_EVENT, sync);
        return () => window.removeEventListener(SYNC_EVENT, sync);
    }, [load]);

    useEffect(() => {
        setItems((prev) => prev.map((n) => ({ ...n, unread: !readIds.has(n.id) })));
    }, [readIds]);

    const markRead = useCallback((id: string) => {
        const next = getReadIds();
        next.add(id);
        saveReadIds(next);
        setReadIds(next);
    }, []);

    const markAllRead = useCallback(() => {
        const next = getReadIds();
        items.forEach((item) => next.add(item.id));
        saveReadIds(next);
        setReadIds(next);
    }, [items]);

    const unreadCount = items.filter((n) => n.unread).length;

    return { notifications: items, unreadCount, loading, refresh: load, markRead, markAllRead };
}
