import { useT } from "../../lib/i18n";
import { useOptionalOrganization } from "../../contexts/OrganizationContext";

export default function AppFooter() {
    const { tr } = useT();
    const organization = useOptionalOrganization()?.organization;
    const organizationName = organization?.name || tr("Construction ERP");
    return <footer className="app-footer no-print">
        <p>{new Date().getFullYear()} © {organizationName}. {tr("All Right Reserved")}</p>
        <p>{organizationName} {organization?.tagline?.trim() || tr("Project Management")}</p>
    </footer>;
}
