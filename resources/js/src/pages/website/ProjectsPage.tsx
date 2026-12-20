import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import WebsiteLayout from "./WebsiteLayout";
import { PROJECTS_DATA } from "./websiteData";

const FILTERS = ["All", "Commercial", "Infrastructure", "Residential"] as const;

export default function ProjectsPage() {
    const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
    const visible = filter === "All" ? PROJECTS_DATA : PROJECTS_DATA.filter(p => p.tag === filter);

    return (
        <WebsiteLayout>
            <section className="cw-page-hero">
                <div className="cw-container">
                    <div className="cw-breadcrumb">
                        <Link to="/website">Home</Link> / <span>Projects</span>
                    </div>
                    <h1>Our Construction Portfolio</h1>
                    <p>
                        Browse completed and ongoing commercial towers, highways, and residential developments
                        managed through our Construction ERP.
                    </p>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-filter-row">
                    {FILTERS.map(item => (
                        <button
                            key={item}
                            type="button"
                            className={`cw-filter-pill ${filter === item ? "active" : ""}`}
                            onClick={() => setFilter(item)}
                        >
                            {item}
                        </button>
                    ))}
                </div>

                <div className="cw-projects-grid">
                    {visible.map(project => (
                        <Link key={project.id} to={`/website/projects/${project.id}`} className="cw-project-card cw-card-link">
                            <div className="cw-project-thumb" style={{ backgroundImage: `linear-gradient(to bottom, rgba(7, 25, 54, 0.45), rgba(7, 25, 54, 0.1)), url('${project.imageUrl}')`, backgroundSize: "cover", backgroundPosition: "center" }}>
                                <span className="cw-project-pill">{project.tag}</span>
                                <span className="cw-project-pill">{project.status}</span>
                            </div>
                            <div className="cw-project-body">
                                <small style={{ color: "#64748b", fontWeight: 600 }}>{project.location}</small>
                                <h3 style={{ marginTop: 4 }}>{project.title}</h3>
                                <p>{project.shortDesc}</p>
                                <span className="cw-inline-link">
                                    View Project Details <ArrowUpRight size={14} />
                                </span>
                            </div>
                        </Link>
                    ))}
                </div>
            </section>
        </WebsiteLayout>
    );
}
