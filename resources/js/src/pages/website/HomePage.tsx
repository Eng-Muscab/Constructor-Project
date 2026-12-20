import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Building2, HardHat, Layers, PhoneCall, Ruler, ShieldCheck, Truck } from "lucide-react";
import WebsiteLayout, { useWebsiteOrg } from "./WebsiteLayout";
import { PROJECTS_DATA, SERVICES_DATA } from "./websiteData";

const CAPABILITIES = [
    { icon: Building2, label: "Commercial" },
    { icon: HardHat, label: "Civil Works" },
    { icon: Ruler, label: "Architecture" },
    { icon: Layers, label: "Steel & Concrete" },
    { icon: Truck, label: "Heavy Fleet" },
    { icon: ShieldCheck, label: "Safety First" },
];

export default function HomePage() {
    const { companyName, companyPhone, companyEmail, banner } = useWebsiteOrg();
    const [activeService, setActiveService] = useState(0);
    const currentService = SERVICES_DATA[activeService];
    const heroBg = banner || "/assets/images/website/hero-construction.jpg";

    return (
        <WebsiteLayout>
            {/* Hero */}
            <section className="cw-hero-wrap">
                <div className="cw-container">
                    <div className="cw-hero" style={{ backgroundImage: `linear-gradient(95deg, rgba(6, 21, 46, 0.88) 0%, rgba(13, 50, 105, 0.56) 55%, rgba(18, 72, 142, 0.35) 100%), url('${heroBg}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                        <div className="cw-hero-grid-bg" />
                        <span className="cw-hero-watermark" aria-hidden="true">CONSTRUCTION</span>

                        <div className="cw-hero-card">
                            <span className="cw-pill-badge">Built For Excellence</span>
                            <h1>Providing Consistently Excellent Construction</h1>
                            <p>
                                {companyName} delivers commercial, residential, and civil infrastructure projects
                                on schedule — backed by transparent project controls and experienced site engineers.
                            </p>
                            <Link to="/website/services" className="cw-btn-primary">
                                Let&apos;s Get Started <ArrowUpRight size={16} />
                            </Link>
                        </div>

                        <div className="cw-social-rail" aria-label="Contact links">
                            <Link to="/website/contact" aria-label="Contact">f</Link>
                            <Link to="/website/contact" aria-label="Instagram">ig</Link>
                            <Link to="/website/contact" aria-label="LinkedIn">in</Link>
                            <a href={`mailto:${companyEmail}`} aria-label="Email">@</a>
                        </div>
                    </div>
                </div>
            </section>

            {/* Capability Strip */}
            <section className="cw-container">
                <div className="cw-logos-strip">
                    {CAPABILITIES.map(({ icon: IconComp, label }) => (
                        <div key={label} className="cw-logo-item">
                            <span className="cw-logo-icon"><IconComp size={20} /></span>
                            <span>{label}</span>
                        </div>
                    ))}
                </div>
            </section>

            {/* Experience / About */}
            <section className="cw-section cw-container">
                <div className="cw-split-head">
                    <div>
                        <div className="cw-eyebrow">Our Experience</div>
                    </div>
                    <div>
                        <h2>Construction Services That Deliver Precision, Safety And Speed.</h2>
                        <div className="cw-head-actions">
                            <Link to="/website/about" className="cw-btn-primary">
                                Know More <ArrowUpRight size={15} />
                            </Link>
                            <div className="cw-phone-badge">
                                <span className="cw-phone-icon"><PhoneCall size={18} /></span>
                                <div>
                                    <small>Call Us For Any Inquiry</small>
                                    <strong>{companyPhone}</strong>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="cw-bento-grid">
                    <Link to="/website/about" className="cw-bento-photo cw-card-link" style={{ backgroundImage: "linear-gradient(to top, rgba(7, 25, 54, 0.78), rgba(7, 25, 54, 0.15)), url('/assets/images/website/site-engineering.jpg')", backgroundSize: "cover", backgroundPosition: "center" }}>
                        <div className="cw-bento-tag">Site Engineering &amp; Quality Control →</div>
                    </Link>
                    <Link to="/website/projects" className="cw-bento-stat cw-card-link">
                        <strong>520+</strong>
                        <p>Completed projects and experienced engineers ready to build your next landmark.</p>
                    </Link>
                    <Link to="/website/about" className="cw-bento-award cw-card-link">
                        <h3>#1 Certified construction &amp; project management partner</h3>
                        <div className="cw-award-badges">
                            <span className="cw-award-chip">ISO Safety</span>
                            <span className="cw-award-chip">On-Time Delivery</span>
                            <span className="cw-award-chip">Turnkey ERP</span>
                        </div>
                    </Link>
                </div>
            </section>

            {/* Scrolling Marquee */}
            <div className="cw-marquee" aria-hidden="true">
                <div className="cw-marquee-track">
                    <span className="cw-marquee-item">Architecture</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item outline">Civil Engineering</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item">Construction</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item outline">Project Management</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item">Architecture</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item outline">Civil Engineering</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item">Construction</span>
                    <span className="cw-marquee-star">*</span>
                    <span className="cw-marquee-item outline">Project Management</span>
                </div>
            </div>

            {/* Services */}
            <section className="cw-services-section">
                <div className="cw-container">
                    <div className="cw-services-head">
                        <div>
                            <div className="cw-eyebrow">Our Services</div>
                            <h2>Construction Solutions<br />And Services</h2>
                        </div>
                        <Link to="/website/services" className="cw-btn-primary">
                            View All Services <ArrowUpRight size={15} />
                        </Link>
                    </div>

                    <div className="cw-services-grid">
                        <div className="cw-service-list">
                            {SERVICES_DATA.map((item, idx) => (
                                <button
                                    key={item.slug}
                                    type="button"
                                    className={`cw-service-row ${idx === activeService ? "active" : ""}`}
                                    onClick={() => setActiveService(idx)}
                                >
                                    <div>
                                        <small>{item.code} {item.category}</small>
                                        <strong>{item.title}</strong>
                                    </div>
                                    <span className="cw-circle-arrow">
                                        <ArrowUpRight size={16} />
                                    </span>
                                </button>
                            ))}
                        </div>

                        <div className="cw-service-showcase" style={{ backgroundImage: `linear-gradient(155deg, rgba(7, 25, 54, 0.9) 0%, rgba(13, 43, 92, 0.78) 100%), url('${currentService.imageUrl}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                            <div>
                                <span className="cw-pill-badge">{currentService.category}</span>
                                <h3>{currentService.title}</h3>
                                <p>{currentService.shortDesc}</p>
                            </div>
                            <div className="cw-service-metrics">
                                <div className="cw-metric-box">
                                    <strong>{currentService.statA}</strong>
                                    <span>{currentService.labelA}</span>
                                </div>
                                <div className="cw-metric-box">
                                    <strong>{currentService.statB}</strong>
                                    <span>{currentService.labelB}</span>
                                </div>
                            </div>
                            <div style={{ marginTop: 20 }}>
                                <Link to={`/website/services/${currentService.slug}`} className="cw-btn-primary">
                                    Explore {currentService.title} <ArrowUpRight size={15} />
                                </Link>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Featured Projects */}
            <section className="cw-section cw-container">
                <div className="cw-services-head">
                    <div>
                        <div className="cw-eyebrow">Our Portfolio</div>
                        <h2>Featured Construction Projects</h2>
                    </div>
                    <Link to="/website/projects" className="cw-btn-primary">
                        All Projects <ArrowUpRight size={15} />
                    </Link>
                </div>
                <div className="cw-projects-grid">
                    {PROJECTS_DATA.slice(0, 3).map(project => (
                        <Link key={project.id} to={`/website/projects/${project.id}`} className="cw-project-card cw-card-link">
                            <div className="cw-project-thumb" style={{ backgroundImage: `linear-gradient(to bottom, rgba(7, 25, 54, 0.45), rgba(7, 25, 54, 0.1)), url('${project.imageUrl}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                                <span className="cw-project-pill">{project.tag}</span>
                                <span className="cw-project-pill">{project.status}</span>
                            </div>
                            <div className="cw-project-body">
                                <h3>{project.title}</h3>
                                <p>{project.shortDesc}</p>
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
        </WebsiteLayout>
    );
}
