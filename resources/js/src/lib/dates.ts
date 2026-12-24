/** A date the way every table shows it, for example "Dec 08, 2026". Empty when there is no valid date. */
export const dateText = (value: unknown): string => {
    const date = value ? new Date(String(value)) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "";
};
