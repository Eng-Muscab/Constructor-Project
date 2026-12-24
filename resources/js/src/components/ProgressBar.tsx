export const progressLabel = (value: number): string => value >= 100 ? "Done" : value > 0 ? "In progress" : "Not started";

export function ProgressBar({ value, label }: { value: number; label: string }) {
    return <span className={`work-progress${value >= 100 ? " is-done" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <i style={{ width: `${value}%` }}/>
    </span>;
}
