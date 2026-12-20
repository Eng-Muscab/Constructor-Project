import { useEffect, useState } from "react";

const tones = ["primary", "secondary", "success", "info", "purple", "teal", "orange", "pink"];

const initialsOf = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0] || "?").slice(0, 2).toUpperCase();
};

const hashName = (name: string): number =>
    Math.abs([...name].reduce((sum, c) => sum + c.charCodeAt(0), 0));

/** DreamPOS "avatar" — uploaded photo when present, otherwise profile portrait or soft-coloured initials. */
export default function Avatar({ name, photo, size = "md", className = "" }: { name: string; photo?: string | null; size?: "sm" | "md" | "lg" | "xl"; className?: string }) {
    const hash = hashName(name || "User");
    const tone = tones[hash % tones.length];
    const fallback = `/assets/img/profiles/avatar-${String((hash % 6) + 1).padStart(2, "0")}.jpg`;
    const [src, setSrc] = useState<string>(photo || fallback);
    const [useInitials, setUseInitials] = useState(false);

    useEffect(() => {
        setSrc(photo || fallback);
        setUseInitials(false);
    }, [photo, fallback]);

    const handleError = () => {
        if (src !== fallback) {
            setSrc(fallback);
        } else {
            setUseInitials(true);
        }
    };

    if (useInitials) {
        return (
            <span className={`avatar avatar-${size} avatar-tone-${tone} ${className}`.trim()} aria-hidden="true">
                {initialsOf(name || "U")}
            </span>
        );
    }

    return (
        <span className={`avatar avatar-${size} ${className}`.trim()}>
            <img src={src} alt={name ? `${name} avatar` : ""} loading="lazy" decoding="async" onError={handleError} />
        </span>
    );
}

/** Person cell used in tables: avatar + name (+ optional sub line). */
export function PersonCell({ name, sub, photo }: { name: string; sub?: string; photo?: string | null }) {
    return (
        <div className="userimgname">
            <Avatar name={name} photo={photo} />
            <div>
                <b>{name}</b>
                {sub && <small>{sub}</small>}
            </div>
        </div>
    );
}
