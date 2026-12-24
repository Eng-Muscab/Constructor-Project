/**
 * One required check for every form: pressing Save marks each field that is empty (or not valid) with a red
 * border and a red message under it, instead of the browser's own bubble. The look is in styles/datatables.css.
 * A field is a `.field` whose label ends in * or whose input is `required`.
 */
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const MARKED = ".field[data-error]";
/** Our dropdown and date picker are buttons, so the browser cannot check them. */
const PICKER = ".search-select-control, .construction-date-input";

const pickerOf = (field: Element) => field.querySelector<HTMLButtonElement>(PICKER);
const controlOf = (field: Element) => field.querySelector<Control>("input:not([type=hidden]):not([type=file]), select, textarea");
const labelOf = (field: Element) => field.querySelector(":scope > span, :scope > label")?.textContent?.trim() || "";

const problemOf = (field: Element): string => {
    const label = labelOf(field);
    const empty = `${label.replace(/\*/g, "").replace(/\s*\([^)]*\)/g, "").trim() || "This field"} is required.`;
    const picker = pickerOf(field);
    if (picker) return label.includes("*") && !picker.disabled && picker.hasAttribute("data-empty") ? empty : "";
    const control = controlOf(field);
    if (!control?.willValidate) return "";
    if (control.required && !control.value.trim()) return control.dataset.required || empty;
    return control.validity.valid ? "" : control.validationMessage;
};

const mark = (field: Element, problem: string) => {
    const target = pickerOf(field) || controlOf(field);
    if (problem) {
        field.setAttribute("data-error", problem);
        target?.setAttribute("aria-invalid", "true");
        target?.setAttribute("aria-description", problem);
    } else {
        field.removeAttribute("data-error");
        target?.removeAttribute("aria-invalid");
        target?.removeAttribute("aria-description");
    }
};

export function installRequiredFields() {
    // Enter in a field also arrives here: the browser turns it into a click on the form's Save button.
    document.addEventListener("click", event => {
        const button = (event.target as Element).closest?.("button");
        const form = button?.type === "submit" && !button.disabled ? button.form : null;
        if (!form || form.noValidate) return;
        const wrong = Array.from(form.querySelectorAll(".field")).filter(field => {
            const problem = problemOf(field);
            mark(field, problem);
            return problem;
        });
        if (!wrong.length) return;
        event.preventDefault();
        event.stopPropagation();
        (pickerOf(wrong[0]) || controlOf(wrong[0]))?.focus();
    }, true);

    // A marked field is cleared as soon as it is filled in.
    const recheck = () => {
        if (document.querySelector(MARKED)) {
            window.setTimeout(() => document.querySelectorAll(MARKED).forEach(field => mark(field, problemOf(field))), 50);
        }
    };
    ["input", "change", "click", "keyup"].forEach(name => document.addEventListener(name, recheck));
}
