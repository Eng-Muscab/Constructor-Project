import React, { useEffect, useId, useRef } from "react";
import Icon from "./Icon";

const FOCUSABLE_SELECTOR = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled]):not([type='hidden'])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Open modals, newest last. Only the top one answers Escape and Tab, so a modal opened from another closes on its own. */
const openModals: symbol[] = [];

type ModalProps = {
    open: boolean;
    title: string;
    subtitle?: string;
    subtitleBadge?: { label: string; tone: "success" | "info" | "warning" | "danger" };
    children: React.ReactNode;
    onClose: () => void;
    footer?: React.ReactNode;
    size?: "normal" | "wide" | "extraWide";
    variant?: "form" | "confirm";
};

export default function Modal({
    open,
    title,
    subtitle,
    subtitleBadge,
    children,
    onClose,
    footer,
    size = "normal",
    variant = "form",
}: ModalProps) {
    const titleId = useId();
    const cardRef = useRef<HTMLDivElement>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        if (!open) return;

        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const self = Symbol("modal");
        openModals.push(self);
        document.body.classList.add("modal-open");

        const focusTimer = window.setTimeout(() => {
            const card = cardRef.current;
            if (!card) return;
            const firstFocusable = card.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
            if (firstFocusable) firstFocusable.focus();
            else card.focus();
        }, 10);

        const handleKeyDown = (event: KeyboardEvent) => {
            if (openModals[openModals.length - 1] !== self) return;
            if (event.key === "Escape") {
                event.preventDefault();
                onCloseRef.current();
                return;
            }
            if (event.key === "Tab" && cardRef.current) {
                const focusables = Array.from(cardRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
                    .filter((el) => el.offsetParent !== null || el === document.activeElement);
                if (!focusables.length) {
                    event.preventDefault();
                    return;
                }
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (event.shiftKey && (document.activeElement === first || !cardRef.current.contains(document.activeElement))) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            document.removeEventListener("keydown", handleKeyDown);
            openModals.splice(openModals.indexOf(self), 1);
            if (!openModals.length) document.body.classList.remove("modal-open");
            previousFocusRef.current?.focus();
        };
    }, [open]);

    if (!open) return null;

    const sizeClass = size === "wide" ? "modal-wide" : size === "extraWide" ? "modal-extra-wide" : "";
    const variantClass = variant === "confirm" ? "confirm-modal" : "";

    return (
        <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <button type="button" className="modal-backdrop" onClick={onClose} aria-label="Close modal" />
            <div ref={cardRef} tabIndex={-1} className={`modal-card ${sizeClass} ${variantClass}`.trim()}>
                {variant === "confirm" ? (
                    <>
                        <div className="confirm-content">
                            <span className="confirm-trash"><Icon name="delete" size={23} /></span>
                            <h2 id={titleId}>{title}</h2>
                            {subtitle && <p>{subtitle}</p>}
                            {children}
                        </div>
                        {footer && <div className="confirm-footer">{footer}</div>}
                    </>
                ) : (
                    <>
                        <div className="modal-header">
                            <div className="modal-header-copy">
                                <h2 id={titleId}>{title}</h2>
                                {(subtitle || subtitleBadge) && (
                                    <p className="modal-subtitle">
                                        {subtitle && <span>{subtitle}</span>}
                                        {subtitleBadge && (
                                            <span className={`modal-action-badge modal-action-badge--${subtitleBadge.tone}`}>
                                                {subtitleBadge.label}
                                            </span>
                                        )}
                                    </p>
                                )}
                            </div>
                            <button type="button" className="modal-close" onClick={onClose} aria-label="Close modal">
                                <Icon name="close" size={15} />
                            </button>
                        </div>
                        <div className="modal-body">{children}</div>
                        {footer && <div className="modal-footer">{footer}</div>}
                    </>
                )}
            </div>
        </div>
    );
}
