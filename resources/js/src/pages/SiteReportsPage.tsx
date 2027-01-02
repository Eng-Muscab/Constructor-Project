import PageHead from "../components/PageHead";
import SiteReports from "../components/SiteReports";

/** Projects → Site Reports: what the contract engineers did each day, on every project. */
export default function SiteReportsPage() {
    return <section className="construction-page construction-page--flat attendance-page">
        <SiteReports head={({ onExport, onRefresh, add }) => <PageHead title="Site Reports" description="What the contract engineers did each day, with their workers and photos" onExport={onExport} onRefresh={onRefresh}>{add}</PageHead>}/>
    </section>;
}
