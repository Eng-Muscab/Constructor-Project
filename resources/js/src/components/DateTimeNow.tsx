import { useEffect, useState } from "react";
import { CalendarDays, Clock3 } from "lucide-react";

const dayText = (now: Date) => now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const timeText = (now: Date) => now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** Today's date and the current time on the viewer's own clock. */
export default function DateTimeNow() {
    const [{ day, time }, setNow] = useState(() => ({ day: dayText(new Date()), time: timeText(new Date()) }));

    useEffect(() => {
        const timer = window.setInterval(() => {
            const now = new Date();
            const next = { day: dayText(now), time: timeText(now) };
            // Checked every second so the minute turns on time, but redrawn only when it does.
            setNow((shown) => shown.day === next.day && shown.time === next.time ? shown : next);
        }, 1000);
        return () => window.clearInterval(timer);
    }, []);

    return (
        <div className="ov-now">
            <span><CalendarDays size={16} aria-hidden="true" />{day}</span>
            <span><Clock3 size={16} aria-hidden="true" />{time}</span>
        </div>
    );
}
