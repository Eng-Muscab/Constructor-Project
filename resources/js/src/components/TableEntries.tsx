type Props = {
    page: number;
    perPage: number;
    total: number;
    onPerPage: (value: number) => void;
    sizes?: number[];
};

/** Bottom left of every table: "Showing 1 to 9 of 9 entries" and the number of rows per page. */
export default function TableEntries({ page, perPage, total, onPerPage, sizes = [10, 25, 50] }: Props) {
    const from = total ? (page - 1) * perPage + 1 : 0;
    const to = Math.min(page * perPage, total);
    return (
        <div className="dt-entries">
            <span>Showing {from} to {to} of {total} entries</span>
            <select aria-label="Rows per page" title="Rows per page" value={perPage} onChange={(event) => onPerPage(Number(event.target.value))}>
                {sizes.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
        </div>
    );
}
