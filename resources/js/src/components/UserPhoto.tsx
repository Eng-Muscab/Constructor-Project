import { useState } from "react";

/** A square with the first letters of the name, for people without a photo. */
const initialsPicture = (name: string): string => {
    const letters = name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase() || "U";
    const safe = letters.replace(/[&<>"']/g, "");
    const color = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#2F87C7";
    return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${color}"/><text x="20" y="21" fill="#fff" font-family="Nunito,Arial,sans-serif" font-size="16" font-weight="700" text-anchor="middle" dominant-baseline="middle">${safe}</text></svg>`)}`;
};

/** The user's photo, or their initials when there is none or it cannot be opened. */
export default function UserPhoto({ src, name, className, alt = name }: { src?: string | null; name: string; className?: string; alt?: string }) {
    const [broken, setBroken] = useState("");
    return <img className={className} src={src && src !== broken ? src : initialsPicture(name)} alt={alt} onError={() => { if (src) setBroken(src); }}/>;
}
