import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, CheckCircle2 } from "lucide-react";
import WebsiteLayout from "./WebsiteLayout";
import { SERVICES_DATA } from "./websiteData";

export default function ServiceDetailPage() {
    const { slug } = useParams();
    const service = SERVICES_DATA.find(s => s.slug === slug) || SERVICES_DATA[0];
    const otherServices = SERVICES_DATA.filter(s => s.slug !== service.slug);

    return (
        <WebsiteLayout>
            <section className="cw-page-hero">
                <div className="cw-container">
                    <div className="cw-breadcrumb">
                        <Link to="/website">Home</Link> / <Link to="/website/services">Services</Link> / <span>{service.title}</span>
                    </div>
                    <span className="cw-pill-badge">{service.code} · {service.category}</span>
                    <h1>{service.title}</h1>
                    <p>{service.shortDesc}</p>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-two-col">
                    <div>
                        <div className="cw-eyebrow">Service Overview</div>
                        <h2 className="cw-h2">Scope &amp; Engineering Deliverables</h2>
                        <p className="cw-body-p">{service.fullDesc}</p>

                        <h3 style={{ marginTop: 28, marginBottom: 14, fontSize: 18 }}>Key Deliverables</h3>
                        <div className="cw-check-list">
                            {service.deliverables.map(item => (
                                <div key={item}><CheckCircle2 size={18} /> {item}</div>
                            ))}
                        </div>

                        <div style={{ marginTop: 28, display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <Link to="/website/contact" className="cw-btn-primary">
                                Request Quote for {service.title} <ArrowUpRight size={15} />
                            </Link>
                            <Link to="/website/services" className="cw-login-link" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <ArrowLeft size={14} /> All Services
                            </Link>
                        </div>
                    </div>

                    <div className="cw-service-showcase" style={{ backgroundImage: `linear-gradient(155deg, rgba(7, 25, 54, 0.9) 0%, rgba(13, 43, 92, 0.78) 100%), url('${service.imageUrl}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                        <div>
                            <span className="cw-pill-badge">Performance Metrics</span>
                            <h3>Why Choose Us for {service.title}</h3>
                            <p>Every engagement is backed by certified engineers, strict QA checklists, and live ERP cost tracking.</p>
                        </div>
                        <div className="cw-service-metrics">
                            <div className="cw-metric-box">
                                <strong>{service.statA}</strong>
                                <span>{service.labelA}</span>
                            </div>
                            <div className="cw-metric-box">
                                <strong>{service.statB}</strong>
                                <span>{service.labelB}</span>
                            </div>
                        </div>
                        <div className="cw-award-badges" style={{ marginTop: 20 }}>
                            {service.standards.map(std => (
                                <span key={std} className="cw-project-pill">{std}</span>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            <section className="cw-services-section">
                <div className="cw-container">
                    <h2 className="cw-h2" style={{ marginBottom: 24 }}>Other Construction Services</h2>
                    <div className="cw-projects-grid">
                        {otherServices.map(item => (
                            <Link key={item.slug} to={`/website/services/${item.slug}`} className="cw-info-box cw-card-link">
                                <small style={{ color: "#f15a29", fontWeight: 700 }}>{item.code} · {item.category}</small>
                                <h3 style={{ marginTop: 6 }}>{item.title}</h3>
                                <p>{item.shortDesc}</p>
                            </Link>
                        ))}
                    </div>
                </div>
            </section>
        </WebsiteLayout>
    );
}
