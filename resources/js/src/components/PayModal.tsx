import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { usePaymentMethods } from "../hooks/usePaymentMethods";
import { usePermission } from "../hooks/usePermission";
import DatePicker, { isoDateTime } from "./DatePicker";
import Modal from "./Modal";
import SearchSelect from "./SearchSelect";

export type PaymentFields = { payment_method_id: number; payment_date: string; reference: string | null };

type Props = {
    open: boolean;
    title: string;
    subtitle?: string;
    submitLabel: string;
    /** Sends the payment; what it throws is shown in the form. */
    onPay: (payment: PaymentFields) => Promise<void>;
    onClose: () => void;
    /** What is being paid, shown above the payment fields. */
    children: ReactNode;
};

/** The form behind every "Pay" button: Waafi or another payment method, date and reference. */
export default function PayModal({ open, title, subtitle, submitLabel, onPay, onClose, children }: Props) {
    const { hasPermission } = usePermission();
    const methods = usePaymentMethods(open);
    const [method, setMethod] = useState("");
    const [date, setDate] = useState("");
    const [reference, setReference] = useState("");
    const [error, setError] = useState("");
    const [paying, setPaying] = useState(false);

    useEffect(() => {
        if (!open) return;
        setMethod("");
        setDate(isoDateTime());
        setReference("");
        setError("");
    }, [open]);
    useEffect(() => { if (open && methods.length === 1) setMethod(methods[0].value); }, [open, methods]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (paying) return;
        if (!method) return setError("Select a payment method.");
        if (!date) return setError("Select the payment date.");
        setPaying(true);
        setError("");
        try {
            await onPay({ payment_method_id: Number(method), payment_date: date, reference: reference.trim() || null });
        } catch (failure) {
            setError((failure as { message?: string })?.message || "The payment could not be saved.");
        } finally {
            setPaying(false);
        }
    };

    return <Modal open={open} title={title} subtitle={subtitle} onClose={() => { if (!paying) onClose(); }} footer={<>
        <button type="button" className="btn btn-cancel" onClick={onClose} disabled={paying}>Cancel</button>
        <button type="submit" form="pay-form" className="btn btn-primary" disabled={paying}>{paying ? "Saving…" : submitLabel}</button>
    </>}>
        <form id="pay-form" className="clean-form form-grid" onSubmit={submit}>
            {children}
            <label className="field"><span>Payment method<i>*</i></span>
                <SearchSelect value={method} choices={methods} onChange={setMethod} placeholder="Select payment method"/>
            </label>
            <label className="field"><span>Payment date & time<i>*</i></span>
                <DatePicker withTime value={date} onChange={setDate} placeholder="Select payment date" ariaLabel="Payment date & time"/>
            </label>
            {!methods.length && hasPermission("create payment methods") && <p className="field full"><Link to="/construction/payment-methods">Add a payment method</Link></p>}
            <label className="field full"><span>Reference</span>
                <input value={reference} maxLength={120} onChange={(event) => setReference(event.target.value)} placeholder="e.g. Waafi transaction number"/>
            </label>
            {error && <div role="alert" className="alert alert-danger">{error}</div>}
        </form>
    </Modal>;
}
