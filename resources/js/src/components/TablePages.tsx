const pageList = (current: number, total: number): (number | "…")[] => {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages: (number | "…")[] = [1];
    const start = Math.max(2, current - 1), end = Math.min(total - 1, current + 1);
    if (start > 2) pages.push("…");
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < total - 1) pages.push("…");
    pages.push(total);
    return pages;
};

/** Bottom right of every table: the page numbers with the previous and next arrows. */
export default function TablePages({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
    const last = Math.max(1, pages);
    return (
        <div className="circle-pagination dt-pages">
            <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹</button>
            {pageList(page, last).map((p, i) => p === "…"
                ? <span key={`gap-${i}`} className="dt-gap">…</span>
                : p === page
                    ? <b key={p} aria-current="page">{p}</b>
                    : <button key={p} type="button" className="dt-page" aria-label={`Page ${p}`} onClick={() => onPage(p)}>{p}</button>)}
            <button type="button" aria-label="Next page" disabled={page >= last} onClick={() => onPage(page + 1)}>›</button>
        </div>
    );
}
