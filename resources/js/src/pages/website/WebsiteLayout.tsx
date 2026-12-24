import { FormEvent, ReactNode, useLayoutEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ArrowUpRight, Building2, Menu, X } from "lucide-react";
import { useOptionalOrganization } from "../../contexts/OrganizationContext";
import "../../styles/company-website.css";

type WebsiteLayoutProps = {
    children: ReactNode;
    onOpenQuote?: () => void;
};

export function useWebsiteOrg() {
    const organization = useOptionalOrganization()?.organization;
    return {
        organization,
        companyName: organization?.name || "Dhamays Construction",
        companyPhone: organization?.phone || "+252 61 500 0000",
        companyEmail: organization?.email || "info@dhamaysconstruction.com",
        companyAddress: organization?.address || "Maka Al-Mukarama Road, Building 14",
        companyCity: [organization?.city, organization?.country].filter(Boolean).join(", ") || "Mogadishu, Somalia",
        tagline: organization?.tagline || "Integrated Construction & Engineering Project Management.",
        logo: organization?.logo_url || null,
        banner: (organization as { banner_url?: string | null } | null)?.banner_url || null,
    };
}

export default function WebsiteLayout({ children }: WebsiteLayoutProps) {
    const { companyName, companyPhone, companyEmail, companyCity, tagline, logo } = useWebsiteOrg();
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [quoteOpen, setQuoteOpen] = useState(false);
    const [quoteSent, setQuoteSent] = useState(false);

    // The public website has light colours only; the app gets its own theme back on leaving.
    useLayoutEffect(() => {
        const root = document.documentElement;
        const appTheme = root.dataset.theme;
        root.dataset.theme = "light";
        return () => { root.dataset.theme = appTheme; };
    }, []);

    const handleQuoteSubmit = (e: FormEvent) => {
        e.preventDefault();
        setQuoteSent(true);
    };

    const openQuote = () => {
        setQuoteSent(false);
        setQuoteOpen(true);
    };

    return (
        <div className="cw-page">
            <header className="cw-header">
                <div className="cw-container cw-nav-inner">
                    <Link to="/website" className="cw-brand">
                        {logo ? (
                            <img src={logo} alt={companyName} className="cw-brand-logo" />
                        ) : (
                            <span className="cw-brand-mark" aria-hidden="true">
                                <Building2 size={20} />
                            </span>
                        )}
                        <span>{companyName}</span>
                    </Link>

                    <nav className="cw-nav-links" aria-label="Primary">
                        <NavLink to="/website" end className={({ isActive }) => isActive ? "active" : undefined}>Home</NavLink>
                        <NavLink to="/website/about" className={({ isActive }) => isActive ? "active" : undefined}>About Us</NavLink>
                        <NavLink to="/website/services" className={({ isActive }) => isActive ? "active" : undefined}>Services</NavLink>
                        <NavLink to="/website/projects" className={({ isActive }) => isActive ? "active" : undefined}>Projects</NavLink>
                        <NavLink to="/website/contact" className={({ isActive }) => isActive ? "active" : undefined}>Contact</NavLink>
                    </nav>

                    <div className="cw-nav-actions">
                        <Link to="/auth/login" className="cw-login-link">
                            ERP Login
                        </Link>
                        <button type="button" className="cw-btn-primary" onClick={openQuote}>
                            Free Quote <ArrowUpRight size={15} />
                        </button>
                        <button
                            type="button"
                            className="cw-menu-btn"
                            onClick={() => setMobileMenuOpen(v => !v)}
                            aria-label="Toggle menu"
                        >
                            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
                        </button>
                    </div>
                </div>

                {mobileMenuOpen && (
                    <div className="cw-container cw-mobile-drawer">
                        <NavLink to="/website" end onClick={() => setMobileMenuOpen(false)}>Home</NavLink>
                        <NavLink to="/website/about" onClick={() => setMobileMenuOpen(false)}>About Us</NavLink>
                        <NavLink to="/website/services" onClick={() => setMobileMenuOpen(false)}>Services</NavLink>
                        <NavLink to="/website/projects" onClick={() => setMobileMenuOpen(false)}>Projects</NavLink>
                        <NavLink to="/website/contact" onClick={() => setMobileMenuOpen(false)}>Contact</NavLink>
                        <Link to="/auth/login" className="cw-mobile-login" onClick={() => setMobileMenuOpen(false)}>
                            ERP Staff Login →
                        </Link>
                    </div>
                )}
            </header>

            <main>{children}</main>

            <footer className="cw-footer">
                <div className="cw-container">
                    <div className="cw-footer-grid">
                        <div>
                            <h4>{companyName}</h4>
                            <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 12px" }}>{tagline}</p>
                            <Link to="/auth/login" style={{ color: "#f15a29", fontWeight: 700 }}>
                                Staff &amp; Management ERP Login →
                            </Link>
                        </div>
                        <div>
                            <h4>Company</h4>
                            <Link to="/website">Home</Link>
                            <Link to="/website/about">About Us</Link>
                            <Link to="/website/services">Services</Link>
                            <Link to="/website/projects">Projects</Link>
                            <Link to="/website/contact">Contact</Link>
                        </div>
                        <div>
                            <h4>Services</h4>
                            <Link to="/website/services/design-engineering">Design &amp; Engineering</Link>
                            <Link to="/website/services/commercial-residential-builds">Commercial Builds</Link>
                            <Link to="/website/services/infrastructure-roads">Infrastructure &amp; Roads</Link>
                            <Link to="/website/services/renovation-mep-systems">Renovation &amp; MEP</Link>
                        </div>
                        <div>
                            <h4>Contact</h4>
                            <a href={`tel:${companyPhone}`}>{companyPhone}</a>
                            <a href={`mailto:${companyEmail}`}>{companyEmail}</a>
                            <span style={{ fontSize: 13, color: "#94a3b8" }}>{companyCity}</span>
                        </div>
                    </div>
                    <div className="cw-footer-bottom">
                        <span>© {new Date().getFullYear()} {companyName}. All rights reserved.</span>
                        <span>Powered by Construction ERP</span>
                    </div>
                </div>
            </footer>

            {quoteOpen && (
                <div className="cw-modal-backdrop" role="dialog" aria-modal="true" aria-label="Request a Free Quote">
                    <div className="cw-modal">
                        <div className="cw-modal-head">
                            <h3>Request a Free Quote</h3>
                            <button type="button" className="cw-modal-close" onClick={() => setQuoteOpen(false)} aria-label="Close">×</button>
                        </div>
                        {quoteSent ? (
                            <div>
                                <p style={{ color: "#15803d", fontWeight: 600, marginBottom: 18 }}>
                                    Thank you! Your project inquiry has been received by {companyName}.
                                </p>
                                <button type="button" className="cw-btn-primary" onClick={() => setQuoteOpen(false)}>
                                    Done
                                </button>
                            </div>
                        ) : (
                            <form className="cw-quote-form" onSubmit={handleQuoteSubmit}>
                                <input type="text" required placeholder="Your Full Name / Company" />
                                <input type="tel" required placeholder="Phone Number" />
                                <select defaultValue="Commercial">
                                    <option value="Commercial">Commercial Construction</option>
                                    <option value="Residential">Residential Building</option>
                                    <option value="Infrastructure">Roads &amp; Civil Infrastructure</option>
                                    <option value="Renovation">Renovation &amp; MEP</option>
                                </select>
                                <textarea rows={3} required placeholder="Tell us about your project scope and location..." />
                                <button type="submit" className="cw-btn-primary" style={{ justifyContent: "center" }}>
                                    Submit Quote Request <ArrowUpRight size={15} />
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
