import { useEffect, useState } from "react";

/** The value once it has stopped changing, so a search asks the server once and not on every letter. */
export function useDebounced<T>(value: T, delay = 300): T {
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        const timer = window.setTimeout(() => setSettled(value), delay);
        return () => window.clearTimeout(timer);
    }, [value, delay]);
    return settled;
}
