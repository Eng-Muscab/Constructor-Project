/** The server saves times in UTC as "2026-12-25 10:30:00"; marked as UTC, they are shown in the viewer's own time. */
export const utcTime = (value: string): string => /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(value) ? `${value.replace(" ", "T")}Z` : value;
const DAY = { day: "2-digit", month: "short", year: "numeric" } as const;
/** A date the way every table shows it: "Dec 08, 2026, 10:48 AM", or only the day when no time was saved. Empty when there is no valid date. */
export const dateText = (value: unknown): string => {
    const text = String(value ?? "").replace(/T00:00:00(\.0+)?Z$/, ""); // a whole day, sent as midnight UTC
    const date = text ? new Date(text.length === 10 ? `${text}T00:00:00` : text.replace(" ", "T")) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    return text.length === 10 ? date.toLocaleDateString(undefined, DAY) : date.toLocaleString(undefined, { ...DAY, hour: "2-digit", minute: "2-digit" });
};
