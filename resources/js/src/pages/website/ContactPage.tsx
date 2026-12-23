import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Clock, Mail, MapPin, PhoneCall } from "lucide-react";
import WebsiteLayout, { useWebsiteOrg } from "./WebsiteLayout";

export default function ContactPage() {
    const { companyName, companyPhone, companyEmail, companyAddress, companyCity } = useWebsiteOrg();
    const [submitted, setSubmitted] = useState(false);

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        setSubmitted(true);
    };

    return (
        <WebsiteLayout>
            <section className="cw-page-hero">
                <div className="cw-container">
                    <div className="cw-breadcrumb">
                        <Link to="/website">Home</Link> / <span>Contact</span>
                    </div>
                    <h1>Get In Touch With {companyName}</h1>
                    <p>
                        Discuss your upcoming construction project, request a BOQ estimate, or schedule a site
                        inspection with our engineering team.
                    </p>
                </div>
            </section>

            <section className="cw-section cw-container">
                <div className="cw-two-col">
                    <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
                        <div className="cw-eyebrow">Contact Details</div>
                        <h2 className="cw-h2" style={{ marginBottom: 4 }}>Head Office &amp; Inquiries</h2>

                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><PhoneCall size={18} /></span>
                            <h3>Phone</h3>
                            <p>{companyPhone}</p>
                        </div>
                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><Mail size={18} /></span>
                            <h3>Email</h3>
                            <p>{companyEmail}</p>
                        </div>
                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><MapPin size={18} /></span>
                            <h3>Office Address</h3>
                            <p>{companyAddress}, {companyCity}</p>
                        </div>
                        <div className="cw-info-box">
                            <span className="cw-logo-icon"><Clock size={18} /></span>
                            <h3>Working Hours</h3>
                            <p>Saturday – Thursday: 8:00 AM – 5:00 PM</p>
                        </div>
                    </div>

                    <div className="cw-contact-card">
                        <h3 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 800 }}>Send Us a Project Inquiry</h3>
                        <p style={{ margin: "0 0 22px", color: "#64748b", fontSize: 14 }}>
                            Fill out the form below and an engineer will respond within 24 hours.
                        </p>

                        {submitted ? (
                            <div style={{ padding: 20, borderRadius: 14, background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534" }}>
                                <strong>Inquiry Received!</strong>
                                <p style={{ margin: "6px 0 14px", fontSize: 14 }}>
                                    Thank you for contacting {companyName}. Our team will reach out shortly.
                                </p>
                                <button type="button" className="cw-btn-primary" onClick={() => setSubmitted(false)}>
                                    Send Another Inquiry
                                </button>
                            </div>
                        ) : (
                            <form className="cw-quote-form" onSubmit={handleSubmit}>
                                <input type="text" required placeholder="Full Name / Organization" />
                                <input type="email" required placeholder="Email Address" />
                                <input type="tel" required placeholder="Phone Number" />
                                <select defaultValue="Commercial">
                                    <option value="Commercial">Commercial Construction</option>
                                    <option value="Residential">Residential Development</option>
                                    <option value="Infrastructure">Infrastructure &amp; Roads</option>
                                    <option value="Renovation">Renovation &amp; MEP</option>
                                </select>
                                <textarea rows={4} required placeholder="Project location, estimated size, and timeline..." />
                                <button type="submit" className="cw-btn-primary" style={{ justifyContent: "center" }}>
                                    Submit Inquiry <ArrowUpRight size={15} />
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            </section>
        </WebsiteLayout>
    );
}
