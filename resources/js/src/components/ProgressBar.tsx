import Icon from "./Icon";

export const progressLabel = (value: number): string => value >= 100 ? "Done" : value > 0 ? "In progress" : "Not started";

export function ProgressBar({ value, label }: { value: number; label: string }) {
    return <span className={`work-progress${value >= 100 ? " is-done" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <i style={{ width: `${value}%` }}/>
    </span>;
}

/** A ring that fills up with the percent inside; a check once it is done. */
export function ProgressRing({ value, label }: { value: number; label: string }) {
    return <span className={`work-ring${value >= 100 ? " is-done" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <svg viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r="23"/>
            {value > 0 && <circle className="work-ring__value" cx="26" cy="26" r="23" pathLength={100} strokeDasharray={`${value} 100`}/>}
        </svg>
        {value >= 100 ? <Icon name="check" size={20}/> : <b>{value}%</b>}
    </span>;
}
