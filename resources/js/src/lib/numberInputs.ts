import { toast } from "sonner";

/**
 * Rules for every number and phone box in the app, so no form has to repeat them:
 * - a number box (type="number") takes digits and a decimal point only: no minus, plus or "e";
 * - a phone box (type="tel") takes digits, spaces and "+" only;
 * - a box whose lowest value is above zero (min="0.01", min="1") empties itself when 0 was typed,
 *   and so does a phone number of only zeros.
 * Percentages where 0 means something (progress, budget split) have min="0" and keep it.
 */
const isEditable = (target: EventTarget | null): target is HTMLInputElement =>
    target instanceof HTMLInputElement && (target.type === "number" || target.type === "tel") && !target.readOnly && !target.disabled;

const refuse = (event: InputEvent) => {
    if (!isEditable(event.target) || !event.data) return;
    const allowed = event.data.replace(event.target.type === "tel" ? /[^\d+ ]/g : /[^\d.]/g, "");
    if (allowed === event.data) return;
    event.preventDefault();
    // Pasted text or a whole word from a phone keyboard keeps the part that is allowed: "061-500-0000" becomes "0615000000".
    if (allowed) document.execCommand("insertText", false, allowed);
};

const clearZero = (event: FocusEvent) => {
    const input = event.target;
    if (!isEditable(input) || input.value === "") return;
    const phone = input.type === "tel";
    if (phone ? /[1-9]/.test(input.value) : !(Number(input.min) > 0 && Number(input.value) <= 0)) return;
    // Set through the element itself, so React sees the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    toast.error(phone ? "Enter a real phone number." : "Enter a number more than 0.");
};

export function guardNumberInputs(): void {
    document.addEventListener("beforeinput", refuse, true);
    document.addEventListener("focusout", clearZero, true);
}
