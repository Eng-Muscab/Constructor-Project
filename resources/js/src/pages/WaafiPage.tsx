import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { toast } from "sonner";
import Icon from "../components/Icon";
import ModuleTabs, { ACCOUNTS_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import SearchSelect, { type Choice } from "../components/SearchSelect";
import { usePermission } from "../hooks/usePermission";
import { loadAllRecords } from "../services/constructionOverview";
import axiosInstance from "../utils/axios";
import { currencyChoices } from "../utils/currencies";
import { Toggle } from "./settings/settingsKit";
import WaafiTransactions from "./WaafiTransactions";

type Settings = {
    enabled: boolean;
    allow_partial: boolean;
    environment: string;
    endpoint: string;
    merchant_uid: string | null;
    api_user_id: string | null;
    payment_method_id: number | null;
    currency_code: string;
    timeout_seconds: number | string;
    country_code: string;
    schema_version: string;
    channel: string;
    service: string;
    has_api_key: boolean;
};

const ENVIRONMENTS: Choice[] = [
    { value: "sandbox", label: "Sandbox / Test" },
    { value: "production", label: "Production" },
];
const ENDPOINTS: Record<string, string> = {
    sandbox: "https://sandbox.waafipay.net/asm",
    production: "https://api.waafipay.net/asm",
};

type RequestError = { message?: string; errors?: Record<string, string[]>; response?: { data?: { message?: string; errors?: Record<string, string[]> } } };
const readError = (error: unknown) => {
    const { response, ...own } = (error ?? {}) as RequestError;
    return { message: response?.data?.message || own.message || "The request could not be completed.", errors: response?.data?.errors || own.errors || {} };
};

/** Accounts → Waafi: the company's WAAFI payment gateway and its transactions. */
export default function WaafiPage() {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit waafi settings");
    const canSeeMethods = hasPermission("view payment methods");
    const [settings, setSettings] = useState<Settings | null>(null);
    const [saved, setSaved] = useState<Settings | null>(null);
    const [testing, setTesting] = useState(false);
    const [refresh, setRefresh] = useState(0);
    const [methods, setMethods] = useState<Choice[]>([]);
    const [apiKey, setApiKey] = useState("");
    const [errors, setErrors] = useState<Record<string, string[]>>({});
    const [loadError, setLoadError] = useState("");
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoadError("");
        try {
            const [{ data }, records] = await Promise.all([
                axiosInstance.get("/construction/waafi-settings"),
                canSeeMethods ? loadAllRecords("/construction/payment-methods") : [],
            ]);
            setSettings(data.data);
            setSaved(data.data);
            setMethods(records.filter((row) => Number(row.is_active)).map((row) => ({ value: String(row.id), label: [row.name, row.account_number].filter(Boolean).join(" — ") })));
            setApiKey("");
            setErrors({});
        } catch (error) {
            setLoadError(readError(error).message);
        }
    }, [canSeeMethods]);
    useEffect(() => { void load(); }, [load]);

    const dirty = apiKey.trim() !== "" || JSON.stringify(settings) !== JSON.stringify(saved);
    const set = (values: Partial<Settings>) => setSettings((current) => current && { ...current, ...values });

    const changeEnvironment = (environment: string) => {
        if (!settings) return;
        // An address typed by hand stays; WAAFI's own follows the environment.
        const standard = Object.values(ENDPOINTS).includes(settings.endpoint);
        set({ environment, ...(standard ? { endpoint: ENDPOINTS[environment] } : {}) });
    };

    const test = async () => {
        if (!settings || testing) return;
        setTesting(true);
        setErrors({});
        try {
            const { data } = await axiosInstance.post("/construction/waafi-settings/test", { endpoint: settings.endpoint });
            toast.success(data.message);
        } catch (error) {
            const problem = readError(error);
            setErrors(problem.errors);
            toast.error(problem.errors.endpoint?.[0] ?? problem.message);
        } finally {
            setTesting(false);
        }
    };

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!settings || saving) return;
        setSaving(true);
        setErrors({});
        try {
            const { has_api_key: _hasKey, ...values } = settings;
            const { data } = await axiosInstance.put("/construction/waafi-settings", { ...values, api_key: apiKey.trim() || null });
            setSettings(data.data);
            setSaved(data.data);
            setApiKey("");
            toast.success("Waafi settings saved.");
        } catch (error) {
            const problem = readError(error);
            setErrors(problem.errors);
            toast.error(Object.keys(problem.errors).length ? "Please check the fields marked in red." : problem.message);
        } finally {
            setSaving(false);
        }
    };

    const field = (key: string, label: string, control: React.ReactNode, hint?: string) => (
        <label className="field">
            <span>{label}</span>
            {control}
            {errors[key] ? <small className="field-error" role="alert">{errors[key][0]}</small> : hint && <small>{hint}</small>}
        </label>
    );

    return (
        <section className="construction-page construction-page--flat">
            <PageHead title="WAAFI Payments" description="Secure mobile-wallet collection and invoice posting" onRefresh={() => { void load(); setRefresh((count) => count + 1); }} />
            <ModuleTabs tabs={ACCOUNTS_TABS} />
            {loadError && <div role="alert" className="alert alert-danger">{loadError}</div>}
            {settings && (
                <form className="set-card clean-form" onSubmit={save} autoComplete="off">
                    <h3>
                        <Icon name="money" size={18} /> Gateway Configuration
                        <span className="set-card-switches">
                            <label><Toggle on={settings.enabled} disabled={!canEdit} onChange={(enabled) => set({ enabled })} label="Enabled" /> Enabled</label>
                            <label><Toggle on={settings.allow_partial} disabled={!canEdit} onChange={(allow_partial) => set({ allow_partial })} label="Allow partial payments" /> Allow partial payments</label>
                        </span>
                    </h3>
                    <fieldset className="set-card-body waafi-fields" disabled={!canEdit}>
                        <div className="set-grid">
                            {field("environment", "Environment *", <SearchSelect disabled={!canEdit} value={settings.environment} choices={ENVIRONMENTS} onChange={changeEnvironment} />)}
                            {field("endpoint", "API endpoint *", <input value={settings.endpoint} onChange={(event) => set({ endpoint: event.target.value.trim() })} placeholder="https://" />)}
                            {field("merchant_uid", "Merchant UID *", <input value={settings.merchant_uid ?? ""} onChange={(event) => set({ merchant_uid: event.target.value.trim() })} />)}
                            {field("api_user_id", "API User ID *", <input value={settings.api_user_id ?? ""} onChange={(event) => set({ api_user_id: event.target.value.trim() })} />)}
                            {field("api_key", settings.has_api_key ? "API Key (leave blank to keep current)" : "API Key *",
                                <input type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={settings.has_api_key ? "••••••••••••" : ""} />)}
                            {field("payment_method_id", "Receiving account *", <SearchSelect
                                disabled={!canEdit || !canSeeMethods}
                                value={String(settings.payment_method_id ?? "")}
                                choices={methods}
                                onChange={(value) => set({ payment_method_id: value ? Number(value) : null })}
                                placeholder={methods.length ? "Select account" : "Add a payment method first"}
                            />)}
                            {field("currency_code", "Currency *", <SearchSelect disabled={!canEdit} value={settings.currency_code} choices={currencyChoices(settings.currency_code)} onChange={(currency_code) => set({ currency_code })} />)}
                            {field("timeout_seconds", "Timeout seconds * (time the customer has to enter their PIN)", <input type="number" min={10} max={180} value={settings.timeout_seconds} onChange={(event) => set({ timeout_seconds: event.target.value === "" ? "" : Number(event.target.value) })} />)}
                            {field("country_code", "Default country code *", <input inputMode="numeric" value={settings.country_code} onChange={(event) => set({ country_code: event.target.value.replace(/\D/g, "").slice(0, 4) })} />,
                                `Added to local numbers, e.g. 615123456 → ${settings.country_code || "252"}615123456`)}
                            {field("schema_version", "Schema version (default 1.0)", <input value={settings.schema_version} onChange={(event) => set({ schema_version: event.target.value.trim() })} placeholder="1.0" />)}
                            {field("channel", "Channel (default WEB)", <input value={settings.channel} onChange={(event) => set({ channel: event.target.value.trim().toUpperCase() })} placeholder="WEB" />)}
                            {field("service", "Service (default API_PURCHASE)", <input value={settings.service} onChange={(event) => set({ service: event.target.value.trim().toUpperCase() })} placeholder="API_PURCHASE" />)}
                        </div>
                    </fieldset>
                    {canEdit && <div className="set-card-foot">
                        <button type="button" className="btn btn-outline-primary" onClick={() => void test()} disabled={testing}><Plug size={14} /> {testing ? "Testing…" : "Test Connection"}</button>
                        <button className="btn btn-primary" disabled={!dirty || saving}>{saving ? "Saving…" : "Save WAAFI Settings"}</button>
                    </div>}
                </form>
            )}
            <WaafiTransactions refresh={refresh} />
        </section>
    );
}
