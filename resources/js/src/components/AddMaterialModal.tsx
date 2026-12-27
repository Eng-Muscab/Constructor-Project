import { type FormEvent, useEffect, useState } from "react";
import axiosInstance from "../utils/axios";
import Modal from "./Modal";

export type Material = { id: number; code?: string; name: string; unit?: string | null; category?: string | null };
/** Offered while typing a unit; any other unit can be typed. */
export const MATERIAL_UNITS = ["bag", "piece", "ton", "kg", "m³", "m²", "metre", "litre", "gallon", "roll", "box", "truck"];

type Props = {
    open: boolean;
    /** What was typed in the dropdown before "Add new material". */
    name: string;
    categories: string[];
    onClose: () => void;
    onAdded: (material: Material) => void;
};

/** Registers a new material without leaving the invoice. */
export default function AddMaterialModal({ open, name, categories, onClose, onAdded }: Props) {
    const [form, setForm] = useState({ name: "", category: "", unit: "" });
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        setForm({ name, category: "", unit: "" });
        setError("");
    }, [open, name]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setError("");
        try {
            const response = await axiosInstance.post("/construction/materials", { name: form.name.trim(), category: form.category.trim() || null, unit: form.unit.trim(), is_active: true });
            onAdded(response.data.data);
        } catch (failure) {
            setError((failure as { message?: string })?.message || "The material could not be saved.");
        } finally {
            setSaving(false);
        }
    };

    return <Modal open={open} title="Add Material" subtitle="It is saved in Equipment › Materials and chosen on this invoice." onClose={() => { if (!saving) onClose(); }} footer={<>
        <button type="button" className="btn btn-cancel" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="add-material-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
    </>}>
        <form id="add-material-form" className="form-grid" onSubmit={submit}>
            <label className="field full"><span>Name *</span>
                <input autoFocus required maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="e.g. Cement 50 kg"/>
            </label>
            <label className="field"><span>Category</span>
                <input maxLength={140} list="add-material-categories" value={form.category} onChange={event => setForm({ ...form, category: event.target.value })} placeholder="e.g. Concrete"/>
            </label>
            <label className="field"><span>Unit *</span>
                <input required maxLength={30} list="add-material-units" value={form.unit} onChange={event => setForm({ ...form, unit: event.target.value })} placeholder="e.g. Bag, Ton, Piece"/>
            </label>
            <datalist id="add-material-categories">{categories.map(category => <option key={category} value={category}/>)}</datalist>
            <datalist id="add-material-units">{MATERIAL_UNITS.map(unit => <option key={unit} value={unit}/>)}</datalist>
        </form>
        {error && <div role="alert" className="alert alert-danger">{error}</div>}
    </Modal>;
}
