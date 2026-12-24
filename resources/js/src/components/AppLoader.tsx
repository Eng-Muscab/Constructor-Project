import { useT } from "../lib/i18n";

// The scene is drawn once in resources/views/partials/loader-scene.blade.php; read before React replaces the first screen.
const scene = document.getElementById("loader-scene")?.innerHTML ?? "";

/** The building that goes up while something loads: the whole screen, or only the page's own area, or a table. */
export default function AppLoader({ full = true, size = full ? "full" : "page" }: { full?: boolean; size?: "full" | "page" | "table" }) {
    const { tr } = useT();
    return (
        <div className={`app-loader ${size === "full" ? "" : size === "page" ? "is-page" : "is-page is-table"}`} role="status" aria-label={tr("Loading…")}>
            <div dangerouslySetInnerHTML={{ __html: scene }} />
        </div>
    );
}
