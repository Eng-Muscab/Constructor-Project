import { useEffect, useState } from "react";
import { counted, money as moneyText } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import { ProgressBar } from "./ProgressBar";
import "./project-breakdown.css";

type Finance = {
    currency_code: string;
    contract_amount: number;
    received_amount: number;
    to_receive_amount: number;
    spent_amount: number;
    costs: { label: string; amount: number }[];
    pending_expenses_amount: number;
    left_of_contract: number;
    profit_amount: number;
    other_currency_count: number;
};
type Summary = {
    progress: number;
    sections: { code: string; name: string; progress: number | null }[];
    /** Null for someone who may not see all of the project's money. */
    finance: Finance | null;
};

/** How far the work is and whether the project makes a profit. `version` changes when the breakdown was edited. */
export default function ProjectSummary({ projectId, version }: { projectId: string; version: number }) {
    const [summary, setSummary] = useState<Summary | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let current = true;
        axiosInstance.get(`/construction/projects/${projectId}/summary`)
            .then(response => { if (current) { setSummary(response.data.data); setError(""); } })
            .catch((requestError: unknown) => { if (current) setError(apiError(requestError)); });
        return () => { current = false; };
    }, [projectId, version]);

    if (error) return <div role="alert" className="alert alert-danger">{error}</div>;
    if (!summary) return null;

    const { finance } = summary;
    const money = (amount: number) => moneyText(amount, finance?.currency_code ?? "USD");
    const overBudget = !!finance && finance.left_of_contract < 0;

    return <>
        <section className={`project-summary${finance ? "" : " is-progress-only"}`} aria-label="Project summary">
            <div className="panel">
                <span>Progress</span>
                <strong>{summary.progress}%</strong>
                <ProgressBar value={summary.progress} label="Project progress"/>
                <small>{summary.sections.filter(section => section.progress !== null).map(section => `${section.name} ${section.progress}%`).join(" · ") || "No work added yet"}</small>
            </div>
            {finance && <>
                <div className="panel">
                    <span>Contract</span>
                    <strong>{money(finance.contract_amount)}</strong>
                    <small>{`${money(finance.to_receive_amount)} still to receive`}</small>
                </div>
                <div className="panel">
                    <span>Received</span>
                    <strong>{money(finance.received_amount)}</strong>
                    <small>From the customer</small>
                </div>
                <div className={`panel${overBudget ? " is-loss" : ""}`}>
                    <span>Spent</span>
                    <strong>{money(finance.spent_amount)}</strong>
                    <small>{overBudget ? `${money(-finance.left_of_contract)} over the contract` : `${money(finance.left_of_contract)} left of the contract`}</small>
                    {finance.costs.length > 1 && <small>{finance.costs.map(cost => `${cost.label} ${money(cost.amount)}`).join(" · ")}</small>}
                    {finance.pending_expenses_amount > 0 && <small>{`${money(finance.pending_expenses_amount)} more awaiting approval`}</small>}
                </div>
                <div className={`panel ${finance.profit_amount < 0 ? "is-loss" : finance.profit_amount > 0 ? "is-profit" : ""}`}>
                    <span>{finance.profit_amount < 0 ? "Loss so far" : "Profit so far"}</span>
                    <strong>{money(Math.abs(finance.profit_amount))}</strong>
                    <small>Received minus spent</small>
                </div>
            </>}
        </section>
        {!!finance?.other_currency_count && <p className="project-summary__note">{counted(finance.other_currency_count, "record")} in another currency not included.</p>}
    </>;
}
