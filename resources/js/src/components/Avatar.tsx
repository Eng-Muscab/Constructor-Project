import { initials } from "../lib/schoolData";

const tones = ["primary", "secondary", "success", "info", "purple", "teal", "orange", "pink"];

/** DreamPOS "avatar" — uploaded photo when present, otherwise soft-coloured initials. */
export default function Avatar({ name, photo, size = "md" }: { name: string; photo?: string; size?: "sm" | "md" | "lg" | "xl" }) {
    const tone = tones[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % tones.length];
    const fallback = `/assets/img/warehouse/avatar-${String((Math.abs([...name].reduce((sum, c) => sum + c.charCodeAt(0), 0)) % 10) + 1).padStart(2, "0")}.png`;
    return photo
        ? <span className={`avatar avatar-${size}`}><img src={photo} alt="" onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = fallback; }}/></span>
        : <span className={`avatar avatar-${size}`}><img src={fallback} alt=""/></span>;
}

/** Person cell used in tables: avatar + name (+ optional sub line). */
export function PersonCell({ name, sub, photo }: { name: string; sub?: string; photo?: string }) {
    return <div className="userimgname"><Avatar name={name} photo={photo}/><div><b>{name}</b>{sub && <small>{sub}</small>}</div></div>;
}
