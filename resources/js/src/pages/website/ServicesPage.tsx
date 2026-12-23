import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import WebsiteLayout from "./WebsiteLayout";
import { SERVICES_DATA } from "./websiteData";

const PROCESS_STEPS = [
    { step: "01", title: "Site Survey & Feasibility", desc: "Geotechnical testing, architectural concepting, and regulatory checks." },
    { step: "02", title: "BOQ & Contract Planning", desc: "Detailed Bill of Quantities, material scheduling, and milestone budgeting." },
    { step: "03", title: "Execution & QA Control", desc: "Dedicated site engineers with daily ERP progress and quality logs." },
    { step: "04", title: "Testing & Handover", desc: "Final MEP commissioning, snag resolution, and warranty documentation." },
];

export default function ServicesPage() {
    return (
        <WebsiteLayout>
            <section className="cw-page-hero">
                <div className="cw-container">
                    <div className="cw-breadcrumb">
                        <Link to="/website">Home</Link> / <span>Services</span>
                    </div>
                    <h1>Construction Solutions &amp; Engineering Services</h1>
                    <p>
                        Explore our specialized divisions covering architectural design, turnkey building execution,
                        civil infrastructure, and MEP systems.
                    </p>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-services-catalog">
                    {SERVICES_DATA.map(service => (
                        <article key={service.slug} className="cw-catalog-card">
                            <div className="cw-catalog-banner" style={{ backgroundImage: `linear-gradient(145deg, rgba(7, 25, 54, 0.88), rgba(13, 43, 92, 0.72)), url('${service.imageUrl}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                                <span className="cw-pill-badge">{service.code} · {service.category}</span>
                                <h3>{service.title}</h3>
                            </div>
                            <div className="cw-catalog-body">
                                <p>{service.shortDesc}</p>
                                <div className="cw-award-badges" style={{ marginBottom: 18 }}>
                                    {service.standards.map(std => (
                                        <span key={std} className="cw-award-chip">{std}</span>
                                    ))}
                                </div>
                                <Link to={`/website/services/${service.slug}`} className="cw-btn-primary">
                                    View Full Service Details <ArrowUpRight size={15} />
                                </Link>
                            </div>
                        </article>
                    ))}
                </div>
            </section>

            <section className="cw-services-section">
                <div className="cw-container">
                    <div className="cw-eyebrow">How We Work</div>
                    <h2 className="cw-h2" style={{ marginBottom: 28 }}>Our 4-Stage Delivery Process</h2>
                    <div className="cw-team-grid">
                        {PROCESS_STEPS.map(item => (
                            <div key={item.step} className="cw-info-box">
                                <strong style={{ fontSize: 28, color: "#f15a29" }}>{item.step}</strong>
                                <h3>{item.title}</h3>
                                <p>{item.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>
        </WebsiteLayout>
    );
}
