import { useEffect, useState } from "react";
import { useT } from "../lib/i18n";
import Modal from "./Modal";

export const MIN_DELETE_REASON = 20;

type Props = {
    open: boolean;
    /** e.g. "Delete Student" */
    title: string;
    /** Confirmation question shown in the first step. */
    message: string;
    /** When set, deleting is not allowed and this explanation is shown instead. */
    blocked?: string | null;
    pending?: boolean;
    /** Why the last try failed. */
    error?: string;
    onClose: () => void;
    onDelete: (reason: string) => void;
    /** Other words for something that is not a delete, e.g. cancelling a payment. */
    words?: Partial<typeof WORDS>;
};

const WORDS = {
    keep: "Cancel", yes: "Yes Delete", heading: "Reason for Deleting", note: "This is saved with the deleted record.",
    placeholder: "Explain why this record is being deleted", submit: "Delete", pending: "Deleting…",
};
export const CANCEL_PAYMENT_WORDS: Partial<typeof WORDS> = {
    keep: "Close", yes: "Yes, cancel it", heading: "Reason for Cancelling", note: "This is saved with the cancelled payment.",
    placeholder: "Explain why this payment is being cancelled", submit: "Cancel Payment", pending: "Cancelling…",
};

/** Two-step delete: confirm first, then require a written reason of at least 20 characters. */
export default function DeleteDialog({ open, title, message, blocked, pending, error, onClose, onDelete, words }: Props) {
    const text = { ...WORDS, ...words };
    const { tr } = useT();
    const [step, setStep] = useState<"confirm" | "reason">("confirm");
    const [reason, setReason] = useState("");
    useEffect(() => { if (open) { setStep("confirm"); setReason(""); } }, [open]);

    const length = reason.trim().length;
    const valid = length >= MIN_DELETE_REASON;

    if (step === "confirm" || blocked) return <Modal variant="confirm" open={open} onClose={onClose} title={tr(title)} subtitle={blocked ? tr(blocked) : tr(message)}
        footer={<><button className="btn btn-cancel" onClick={onClose}>{blocked ? tr("Close") : tr(text.keep)}</button>{!blocked && <button className="btn btn-delete-confirm" onClick={() => setStep("reason")}>{tr(text.yes)}</button>}</>}><></></Modal>;

    return <Modal open={open} onClose={onClose} title={tr(text.heading)} subtitle={tr(text.note)}
        footer={<><button className="btn btn-cancel" onClick={onClose}>{tr(text.keep)}</button><button className="btn btn-delete-confirm" disabled={!valid || pending} onClick={() => onDelete(reason.trim())}>{pending ? tr(text.pending) : tr(text.submit)}</button></>}>
        <label className="field delete-reason">
            <span>{tr("Reason")} <i>*</i></span>
            <textarea rows={4} autoFocus value={reason} onChange={event => setReason(event.target.value)} placeholder={tr(text.placeholder)} aria-describedby="delete-reason-count"/>
            <small id="delete-reason-count" className={`reason-count ${valid ? "ok" : ""}`} aria-live="polite">
                <b>{length}</b> / {MIN_DELETE_REASON}
            </small>
        </label>
        {error && <div role="alert" className="alert alert-danger">{error}</div>}
    </Modal>;
}
