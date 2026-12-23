import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, CheckCircle2, MapPin } from "lucide-react";
import WebsiteLayout from "./WebsiteLayout";
import { PROJECTS_DATA } from "./websiteData";

export default function ProjectDetailPage() {
    const { id } = useParams();
    const project = PROJECTS_DATA.find(p => p.id === id) || PROJECTS_DATA[0];

    return (
        <WebsiteLayout>
            <section className="cw-page-hero">
                <div className="cw-container">
                    <div className="cw-breadcrumb">
                        <Link to="/website">Home</Link> / <Link to="/website/projects">Projects</Link> / <span>{project.title}</span>
                    </div>
                    <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                        <span className="cw-pill-badge" style={{ marginBottom: 0 }}>{project.tag}</span>
                        <span className="cw-pill-badge" style={{ marginBottom: 0 }}>{project.status}</span>
                    </div>
                    <h1>{project.title}</h1>
                    <p style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <MapPin size={16} /> {project.location}
                    </p>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-two-col">
                    <div>
                        <div className="cw-eyebrow">Project Summary</div>
                        <h2 className="cw-h2">Engineering Scope &amp; Execution</h2>
                        <p className="cw-body-p">{project.fullDesc}</p>

                        <h3 style={{ marginTop: 28, marginBottom: 14, fontSize: 18 }}>Key Highlights</h3>
                        <div className="cw-check-list">
                            {project.highlights.map(item => (
                                <div key={item}><CheckCircle2 size={18} /> {item}</div>
                            ))}
                        </div>

                        <div style={{ marginTop: 28, display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <Link to="/website/contact" className="cw-btn-primary">
                                Start a Similar Project <ArrowUpRight size={15} />
                            </Link>
                            <Link to="/website/projects" className="cw-login-link" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                <ArrowLeft size={14} /> Back to Portfolio
                            </Link>
                        </div>
                    </div>

                    <div className="cw-service-showcase" style={{ backgroundImage: `linear-gradient(155deg, rgba(7, 25, 54, 0.9) 0%, rgba(13, 43, 92, 0.78) 100%), url('${project.imageUrl}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                        <div>
                            <span className="cw-pill-badge">Project Specifications</span>
                            <h3>{project.title}</h3>
                            <p>{project.shortDesc}</p>
                        </div>
                        <div className="cw-service-metrics">
                            <div className="cw-metric-box">
                                <strong>{project.area}</strong>
                                <span>Total Built Area / Length</span>
                            </div>
                            <div className="cw-metric-box">
                                <strong>{project.duration}</strong>
                                <span>Delivery Timeline</span>
                            </div>
                            <div className="cw-metric-box">
                                <strong>{project.client}</strong>
                                <span>Client</span>
                            </div>
                            <div className="cw-metric-box">
                                <strong>{project.status}</strong>
                                <span>Current Status</span>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        </WebsiteLayout>
    );
}
