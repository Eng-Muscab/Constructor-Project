import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSelector } from "react-redux";
import { currenciesIn } from "../lib/constructionFigures";
import { ConstructionResourceKey, loadConstructionOverview } from "../services/constructionOverview";
import type { IRootState } from "../store";
import { usePermission } from "./usePermission";

const EMPTY = { rows: [], total: 0, error: false, allowed: false };

/** Loads the figures behind the dashboard and analysis pages. Coming back shows the last figures at once and updates them. */
export function useConstructionOverview(keys?: readonly ConstructionResourceKey[]) {
    const { hasPermission } = usePermission();
    const userId = useSelector((state: IRootState) => state.auth.user?.id);
    const [chosenCurrency, setCurrency] = useState("");
    const { data: overview, isPending, refetch } = useQuery({
        queryKey: ["construction-overview", userId, keys ?? "all"],
        queryFn: () => loadConstructionOverview(hasPermission, keys),
    });

    const refresh = async () => { await refetch(); };
    const resource = (key: ConstructionResourceKey) => overview?.resources[key] ?? EMPTY;
    const projects = resource("projects").rows;
    const expenses = resource("expenses").rows;
    const revenues = resource("revenues").rows;
    const currencies = useMemo(() => currenciesIn(projects, expenses, revenues), [projects, expenses, revenues]);
    const currency = currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0] || "USD";

    return { loading: isPending, refresh, resource, projects, expenses, revenues, errors: overview?.errors ?? [], currencies, currency, setCurrency };
}
