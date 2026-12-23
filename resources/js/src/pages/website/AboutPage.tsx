import { Link } from "react-router-dom";
import { ArrowUpRight, Award, CheckCircle2, ShieldCheck, Users } from "lucide-react";
import WebsiteLayout, { useWebsiteOrg } from "./WebsiteLayout";
import { TEAM_MEMBERS } from "./websiteData";

export default function AboutPage() {
    const { companyName, companyCity } = useWebsiteOrg();

    return (
        <WebsiteLayout>
            <section className="cw-page-hero">
                <div className="cw-container">
                    <div className="cw-breadcrumb">
                        <Link to="/website">Home</Link> / <span>About Us</span>
                    </div>
                    <h1>Building Landmarks With Engineering Precision</h1>
                    <p>
                        {companyName} is a full-service construction and civil engineering firm based in {companyCity},
                        combining experienced field teams with real-time ERP project controls.
                    </p>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-two-col">
                    <div>
                        <div className="cw-eyebrow">Who We Are</div>
                        <h2 className="cw-h2">Over Two Decades of Trusted Construction Delivery</h2>
                        <p className="cw-body-p">
                            Every structure we build — from multi-story commercial towers to heavy civil highways — is
                            governed by strict structural engineering standards, transparent BOQ costing, and daily site
                            supervision.
                        </p>
                        <p className="cw-body-p">
                            Our integrated Construction ERP connects procurement, warehouses, site engineers, and
                            finance teams in real time, eliminating material delays and cost overruns.
                        </p>
                        <div className="cw-check-list">
                            <div><CheckCircle2 size={18} /> Full BOQ &amp; milestone transparency</div>
                            <div><CheckCircle2 size={18} /> Certified ISO safety &amp; quality inspections</div>
                            <div><CheckCircle2 size={18} /> Owned heavy machinery &amp; vetted subcontractors</div>
                        </div>
                    </div>

                    <div className="cw-stats-panel">
                        <div className="cw-stat-tile">
                            <strong>520+</strong>
                            <span>Projects Completed</span>
                        </div>
                        <div className="cw-stat-tile">
                            <strong>18+ Yrs</strong>
                            <span>Industry Experience</span>
                        </div>
                        <div className="cw-stat-tile">
                            <strong>140+</strong>
                            <span>Engineers &amp; Specialists</span>
                        </div>
                        <div className="cw-stat-tile">
                            <strong>99.2%</strong>
                            <span>On-Schedule Handover</span>
                        </div>
                    </div>
                </div>
            </section>

            <section className="cw-services-section">
                <div className="cw-container">
                    <div className="cw-eyebrow">Core Values</div>
                    <h2 className="cw-h2" style={{ marginBottom: 28 }}>Mission, Vision &amp; Safety Standards</h2>
                    <div className="cw-projects-grid">
                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><ShieldCheck size={20} /></span>
                            <h3>Zero-Harm Site Safety</h3>
                            <p>Mandatory PPE, daily toolbox talks, and structural load audits on every active site.</p>
                        </div>
                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><Award size={20} /></span>
                            <h3>Quality Without Compromise</h3>
                            <p>Laboratory-tested concrete, certified reinforcement steel, and documented sign-offs.</p>
                        </div>
                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><Users size={20} /></span>
                            <h3>Client-First Transparency</h3>
                            <p>Clear schedules, accurate progress reports, and dedicated project managers.</p>
                        </div>
                    </div>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-services-head">
                    <div>
                        <div className="cw-eyebrow">Leadership</div>
                        <h2 className="cw-h2">Meet Our Engineering Team</h2>
                    </div>
                    <Link to="/website/contact" className="cw-btn-primary">
                        Work With Us <ArrowUpRight size={15} />
                    </Link>
                </div>
                <div className="cw-team-grid">
                    {TEAM_MEMBERS.map(member => (
                        <div key={member.name} className="cw-team-card">
                            <div className="cw-team-avatar">{member.name.split(" ").slice(-1)[0][0]}</div>
                            <h3>{member.name}</h3>
                            <p>{member.role}</p>
                            <span className="cw-award-chip">{member.exp}</span>
                        </div>
                    ))}
                </div>
            </section>
        </WebsiteLayout>
    );
}
