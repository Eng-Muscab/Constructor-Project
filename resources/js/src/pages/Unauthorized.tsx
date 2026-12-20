import { useLocation, useNavigate } from "react-router-dom";
import { useT } from "../lib/i18n";
import Icon from "../components/Icon";
import { authUtils } from "../utils/auth";

const Unauthorized = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { tr } = useT();
    const homePath = authUtils.getHomePage();

    return (
        <main
            style={{
                minHeight: "calc(100vh - 120px)",
                display: "grid",
                placeItems: "center",
                padding: "2rem 1rem",
            }}
        >
            <section
                aria-labelledby="access-denied-title"
                style={{
                    width: "min(480px, 100%)",
                    padding: "2.25rem 2rem",
                    borderRadius: "18px",
                    border: "1px solid var(--line, #e2e8f0)",
                    background: "var(--surface, #ffffff)",
                    boxShadow: "0 18px 44px rgba(15, 23, 42, 0.08)",
                    textAlign: "center",
                    display: "grid",
                    gap: "0.9rem",
                    justifyItems: "center",
                }}
            >
                <div
                    style={{
                        width: "56px",
                        height: "56px",
                        borderRadius: "16px",
                        background: "rgba(220, 38, 38, 0.1)",
                        color: "#dc2626",
                        display: "grid",
                        placeItems: "center",
                    }}
                >
                    <Icon name="shield" size={28} />
                </div>

                <span
                    style={{
                        padding: "0.25rem 0.7rem",
                        borderRadius: "999px",
                        background: "rgba(220, 38, 38, 0.1)",
                        color: "#dc2626",
                        fontSize: "12px",
                        fontWeight: 800,
                        letterSpacing: "0.08em",
                    }}
                >
                    403 · {tr("ACCESS RESTRICTED")}
                </span>

                <h1
                    id="access-denied-title"
                    style={{
                        margin: 0,
                        fontSize: "1.5rem",
                        fontWeight: 800,
                        color: "var(--ink, #0f172a)",
                        letterSpacing: "-0.02em",
                    }}
                >
                    {tr("You don't have access to this page")}
                </h1>

                <p
                    style={{
                        margin: 0,
                        fontSize: "14px",
                        lineHeight: 1.6,
                        color: "var(--muted, #64748b)",
                        maxWidth: "38ch",
                    }}
                >
                    {tr("Your current role does not include permission to open this section. Contact your administrator if you need access, or return to your workspace.")}
                </p>

                <code
                    style={{
                        padding: "0.35rem 0.75rem",
                        borderRadius: "8px",
                        background: "var(--surface-2, #f1f5f9)",
                        border: "1px solid var(--line, #e2e8f0)",
                        color: "var(--ink, #334155)",
                        fontSize: "12.5px",
                    }}
                >
                    {location.pathname}
                </code>

                <div
                    style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "center",
                        gap: "0.65rem",
                        marginTop: "0.5rem",
                    }}
                >
                    <button type="button" className="btn btn-light" onClick={() => navigate(-1)}>
                        <Icon name="arrowLeft" size={15} /> {tr("Go back")}
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => navigate(homePath, { replace: true })}>
                        <Icon name="building" size={15} /> {tr("My Workspace")}
                    </button>
                    <button type="button" className="btn btn-light" onClick={() => navigate("/profile")}>
                        <Icon name="user" size={15} /> {tr("My profile")}
                    </button>
                </div>
            </section>
        </main>
    );
};

export default Unauthorized;
