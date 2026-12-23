import { useCallback, useEffect, useMemo, useState } from "react";
import { currenciesIn } from "../lib/constructionFigures";
import { ConstructionOverview, ConstructionResourceKey, loadConstructionOverview } from "../services/constructionOverview";
import { usePermission } from "./usePermission";

const EMPTY = { rows: [], total: 0, error: false, allowed: false };

/** Loads the figures behind the dashboard and analysis pages. Pass a constant `keys` list. */
export function useConstructionOverview(keys?: readonly ConstructionResourceKey[]) {
    const { hasPermission } = usePermission();
    const [overview, setOverview] = useState<ConstructionOverview | null>(null);
    const [loading, setLoading] = useState(true);
    const [chosenCurrency, setCurrency] = useState("");

    const refresh = useCallback(async () => {
        setLoading(true);
        setOverview(await loadConstructionOverview(hasPermission, keys));
        setLoading(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [keys]);
    useEffect(() => { void refresh(); }, [refresh]);

    const resource = (key: ConstructionResourceKey) => overview?.resources[key] ?? EMPTY;
    const projects = resource("projects").rows;
    const expenses = resource("expenses").rows;
    const revenues = resource("revenues").rows;
    const currencies = useMemo(() => currenciesIn(projects, expenses, revenues), [projects, expenses, revenues]);
    const currency = currencies.includes(chosenCurrency) ? chosenCurrency : currencies[0] || "USD";

    return { loading: loading && !overview, refresh, resource, projects, expenses, revenues, errors: overview?.errors ?? [], currencies, currency, setCurrency };
}
