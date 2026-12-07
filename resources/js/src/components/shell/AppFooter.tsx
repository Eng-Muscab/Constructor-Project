import { useT } from "../../lib/i18n";

export default function AppFooter() {
    const { tr } = useT();
    return <footer className="app-footer no-print">
        <p>{new Date().getFullYear()} © {tr("Construction ERP")}. {tr("All Right Reserved")}</p>
        <p>{tr("Construction Project Management System")}</p>
    </footer>;
}
