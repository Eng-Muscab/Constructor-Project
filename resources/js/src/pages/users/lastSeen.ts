const parse = (value?: string | null): Date | null => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
};

/** The exact time in the viewer's own time zone, e.g. "21 Dec 2026, 4:30 PM". */
export const lastSeenDate = (value?: string | null): string => {
    const date = parse(value);
    if (!date) return "Never";
    const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    return `${day}, ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};

/** "Just now", "25 min ago" or "3 hours ago" for the last day, then the exact time. */
export const formatLastSeen = (value?: string | null, now = Date.now()): string => {
    const date = parse(value);
    if (!date) return "Never";
    const minutes = Math.floor((now - date.getTime()) / 60_000);
    // The time is saved once a minute at most, so someone active right now can be up to two minutes behind.
    if (minutes < 2) return "Just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    return lastSeenDate(value);
};
