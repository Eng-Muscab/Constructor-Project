/** Every typed word must be found somewhere in the row, in any of its values. */
export const matchesSearch = (search: string, values: unknown[]): boolean => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const texts = values.filter((value) => value != null && value !== "").map((value) => {
        const text = String(value).toLowerCase();
        // Dates are kept as 2026-12-23 but shown as 23 Dec 2026.
        const date = /^\d{4}-\d{2}-\d{2}/.test(text) ? new Date(`${text.slice(0, 10)}T00:00:00`) : null;
        return date && !Number.isNaN(date.getTime()) ? `${text} ${date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toLowerCase()}` : text;
    });
    return words.every((typed) => {
        const word = /^\$?[\d,]+(\.\d+)?$/.test(typed) ? typed.replace(/[$,]/g, "") : typed.replace(/,$/, "") || typed;
        // "active" should not bring up "inactive".
        return texts.some((text) => text === "inactive" ? text.startsWith(word) : text.includes(word));
    });
};
