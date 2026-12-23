import { ReactNode, useMemo, useState } from "react";
import { useT } from "../lib/i18n";
import DatePicker from "./DatePicker";
import Icon from "./Icon";

export type FilterOption = { value: string; label: string };
/** `all` is the text shown while nothing is picked, e.g. "All statuses". */
export type FilterSelect = { key: string; all: string; options: FilterOption[] };
export type FilterValues = Record<string, string>;

export const ACTIVE_OPTIONS: FilterOption[] = [{ value: "1", label: "Active" }, { value: "0", label: "Inactive" }];

type Props = {
    selects?: FilterSelect[];
    /** What the dates mean, e.g. "Hire date". Without it there is no date range. */
    dateLabel?: string;
    /** The picked values by select key, plus date_from and date_to. */
    values: FilterValues;
    onChange: (values: FilterValues) => void;
    /** Extra controls before the dropdowns, on the same line. */
    children?: ReactNode;
};

/** The filters beside a table's search box: dropdowns, a date range and a button that clears them all. */
export default function TableFilters({ selects = [], dateLabel, values, onChange, children }: Props) {
    const { tr } = useT();
    const set = (key: string, value: string) => onChange({ ...values, [key]: value });
    const label = dateLabel ? tr(dateLabel) : "";
    return <div className="table-filters">
        {children}
        {selects.map(({ key, all, options }) => <select key={key} aria-label={tr(all)} className={values[key] ? "is-set" : undefined} value={values[key] ?? ""} onChange={event => set(key, event.target.value)}>
            <option value="">{tr(all)}</option>
            {options.map(option => <option key={option.value} value={option.value}>{tr(option.label)}</option>)}
        </select>)}
        {dateLabel && <div className="table-filter-dates" role="group" aria-label={label}>
            <span>{label}</span>
            <DatePicker value={values.date_from ?? ""} max={values.date_to || undefined} onChange={value => set("date_from", value)} placeholder="From" ariaLabel={`${label}: ${tr("From")}`}/>
            <DatePicker value={values.date_to ?? ""} min={values.date_from || undefined} onChange={value => set("date_to", value)} placeholder="To" ariaLabel={`${label}: ${tr("To")}`}/>
        </div>}
        {Object.values(values).some(Boolean) && <button type="button" className="table-filter-clear" onClick={() => onChange({})}><Icon name="close" size={13}/> {tr("Clear")}</button>}
    </div>;
}

type RowSelect<T> = {
    key: string;
    all: string;
    value: (row: T) => unknown;
    /** Text for a value; the value itself by default. */
    label?: (row: T) => string;
    /** Fixed options; otherwise every value found in the rows. */
    options?: FilterOption[];
};

/** Filters for tables that already hold all their rows. Pass a stable `config`. */
export function useRowFilters<T>(rows: T[], config: { selects?: RowSelect<T>[]; dateLabel: string; date: (row: T) => unknown }): { rows: T[]; filters: ReactNode } {
    const [values, setValues] = useState<FilterValues>({});
    const selects = useMemo(() => (config.selects ?? []).map(({ key, all, value, label, options }) => {
        if (options) return { key, all, options };
        const found = new Map<string, string>();
        rows.forEach(row => {
            const id = String(value(row) ?? "");
            if (id && !found.has(id)) found.set(id, label ? label(row) : id);
        });
        return { key, all, options: [...found].map(([id, text]) => ({ value: id, label: text })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })) };
    }), [rows, config]);
    const filtered = useMemo(() => rows.filter(row => {
        if ((config.selects ?? []).some(({ key, value }) => values[key] && String(value(row) ?? "") !== values[key])) return false;
        if (!values.date_from && !values.date_to) return true;
        const day = String(config.date(row) ?? "").slice(0, 10);
        return !!day && (!values.date_from || day >= values.date_from) && (!values.date_to || day <= values.date_to);
    }), [rows, config, values]);
    return { rows: filtered, filters: <TableFilters selects={selects} dateLabel={config.dateLabel} values={values} onChange={setValues}/> };
}
