export type ServiceDetail = {
    slug: string;
    code: string;
    category: string;
    title: string;
    shortDesc: string;
    fullDesc: string;
    statA: string;
    labelA: string;
    statB: string;
    labelB: string;
    deliverables: string[];
    standards: string[];
    imageGradient: string;
    imageUrl: string;
};

export type ProjectDetail = {
    id: string;
    tag: "Commercial" | "Infrastructure" | "Residential";
    status: "Completed" | "In Progress";
    title: string;
    location: string;
    client: string;
    duration: string;
    area: string;
    shortDesc: string;
    fullDesc: string;
    highlights: string[];
    gradient: string;
    imageUrl: string;
};

export const SERVICES_DATA: ServiceDetail[] = [
    {
        slug: "design-engineering",
        code: "01",
        category: "Architecture & Planning",
        title: "Design & Engineering",
        shortDesc: "End-to-end structural engineering, BOQ estimation, and architectural blueprints tailored for commercial and residential developments.",
        fullDesc: "Our architecture and structural engineering division transforms concepts into build-ready blueprints. Every project undergoes geotechnical assessment, 3D structural modeling, and detailed Bill of Quantities (BOQ) estimation so budgets and timelines remain predictable from day one.",
        statA: "180+",
        labelA: "Approved Blueprints",
        statB: "99.2%",
        labelB: "Code Compliance",
        deliverables: [
            "Architectural 2D/3D CAD & BIM models",
            "Structural load & seismic calculations",
            "Complete Bill of Quantities (BOQ) & cost breakdown",
            "Municipal permit & regulatory submission packages",
        ],
        standards: ["ISO 9001 Quality", "Eurocode / ACI Structural", "Green Building Ready"],
        imageGradient: "linear-gradient(135deg, #0b2447 0%, #1d579f 100%)",
        imageUrl: "/assets/images/website/site-engineering.jpg",
    },
    {
        slug: "commercial-residential-builds",
        code: "02",
        category: "Turnkey Execution",
        title: "Commercial & Residential Builds",
        shortDesc: "Full-cycle site execution with dedicated project managers, real-time material tracking, and strict safety milestones.",
        fullDesc: "From multi-story office towers and retail plazas to gated residential communities, we manage every phase of construction. Our site engineers use integrated ERP tracking for daily progress, subcontractor coordination, concrete testing, and quality sign-offs.",
        statA: "520+",
        labelA: "Completed Builds",
        statB: "24/7",
        labelB: "Site Supervision",
        deliverables: [
            "Turnkey foundation-to-finishing execution",
            "Weekly ERP progress & milestone reporting",
            "On-site concrete & steel quality testing",
            "Interior fit-out, facade & landscaping",
        ],
        standards: ["OSHA Site Safety", "Zero-Defect Handover", "Fixed Milestone Schedule"],
        imageGradient: "linear-gradient(135deg, #102a43 0%, #243b53 100%)",
        imageUrl: "/assets/images/website/project-commercial.jpg",
    },
    {
        slug: "infrastructure-roads",
        code: "03",
        category: "Heavy Civil Works",
        title: "Infrastructure & Roads",
        shortDesc: "High-capacity civil infrastructure including asphalt roads, drainage systems, bridges, and industrial concrete foundations.",
        fullDesc: "We execute large-scale civil engineering works built to withstand heavy traffic and harsh weather. Equipped with our own earthmoving fleet, grading machinery, and survey teams, we deliver durable roadways, stormwater networks, and industrial pads.",
        statA: "420 km",
        labelA: "Roads & Utilities",
        statB: "ISO",
        labelB: "Quality Standard",
        deliverables: [
            "Asphalt & reinforced concrete roadworks",
            "Stormwater drainage & culvert networks",
            "Bridges, retaining walls & earthworks",
            "Industrial warehouse slabs & foundations",
        ],
        standards: ["AASHTO Road Spec", "Heavy Fleet Owned", "24/7 Survey Control"],
        imageGradient: "linear-gradient(135deg, #071936 0%, #164c96 100%)",
        imageUrl: "/assets/images/website/project-highway.jpg",
    },
    {
        slug: "renovation-mep-systems",
        code: "04",
        category: "Project Controls",
        title: "Renovation & MEP Systems",
        shortDesc: "Modernization of existing structures alongside certified mechanical, electrical, and plumbing installations.",
        fullDesc: "Whether upgrading an existing commercial facility or installing complex HVAC, power distribution, fire-fighting, and smart building systems, our MEP engineers ensure peak operational efficiency and long-term reliability.",
        statA: "100%",
        labelA: "On-Time Handover",
        statB: "15 Yr",
        labelB: "Structural Warranty",
        deliverables: [
            "Commercial & office interior remodeling",
            "HVAC, chiller & ventilation systems",
            "Medium/low voltage electrical & solar backup",
            "Fire suppression, plumbing & smart BMS",
        ],
        standards: ["IEC Electrical", "ASHRAE HVAC", "15-Year Warranty"],
        imageGradient: "linear-gradient(135deg, #132c52 0%, #1e63c8 100%)",
        imageUrl: "/assets/images/website/hero-construction.jpg",
    },
];

export const PROJECTS_DATA: ProjectDetail[] = [
    {
        id: "horizon-business-tower",
        tag: "Commercial",
        status: "Completed",
        title: "Horizon Business Tower",
        location: "Central Business District",
        client: "Horizon Holdings Ltd.",
        duration: "22 Months",
        area: "18,400 m²",
        shortDesc: "14-story commercial complex with underground parking and smart MEP systems.",
        fullDesc: "A flagship 14-story corporate headquarters featuring two basement parking levels, double-glazed curtain wall facade, high-speed elevators, and automated HVAC and fire-safety systems delivered three weeks ahead of schedule.",
        highlights: [
            "2-level reinforced concrete basement",
            "Energy-efficient curtain wall glazing",
            "Backup solar-hybrid power integration",
            "Zero lost-time safety incidents across 450,000 work hours",
        ],
        gradient: "linear-gradient(135deg, #0d2b5c 0%, #1d579f 100%)",
        imageUrl: "/assets/images/website/project-commercial.jpg",
    },
    {
        id: "central-corridor-highway",
        tag: "Infrastructure",
        status: "Completed",
        title: "Central Corridor Highway",
        location: "Metropolitan Ring Road",
        client: "Regional Infrastructure Authority",
        duration: "16 Months",
        area: "18.5 km",
        shortDesc: "18km dual-carriageway road network with stormwater drainage and lighting.",
        fullDesc: "Full-depth asphalt highway expansion connecting industrial logistics hubs with the port corridor. Included concrete box culverts, pedestrian overpasses, solar street lighting, and heavy-duty axle load surfacing.",
        highlights: [
            "4-lane heavy-duty asphalt carriageway",
            "Integrated stormwater box-culvert drainage",
            "320+ LED solar street lighting poles",
            "Automated weighbridge & safety barriers",
        ],
        gradient: "linear-gradient(135deg, #071936 0%, #12488e 100%)",
        imageUrl: "/assets/images/website/project-highway.jpg",
    },
    {
        id: "al-noor-residential-villas",
        tag: "Residential",
        status: "In Progress",
        title: "Al-Noor Residential Villas",
        location: "Northern Garden District",
        client: "Al-Noor Real Estate Group",
        duration: "18 Months",
        area: "34,000 m²",
        shortDesc: "48 modern family villas with community utilities and landscaped courtyards.",
        fullDesc: "A master-planned gated residential community comprising 48 contemporary two-story villas, paved internal streets, underground water & power distribution, a community mosque, and landscaped green parks.",
        highlights: [
            "48 detached 4-bedroom luxury villas",
            "Underground potable water & power grid",
            "Community clubhouse & landscaped parks",
            "Real-time ERP milestone tracking for buyers",
        ],
        gradient: "linear-gradient(135deg, #163c78 0%, #2b6cb0 100%)",
        imageUrl: "/assets/images/website/project-residential.jpg",
    },
    {
        id: "red-sea-logistics-hub",
        tag: "Commercial",
        status: "Completed",
        title: "Port Logistics & Cold Storage Hub",
        location: "Port Industrial Zone",
        client: "Maritime Cargo Co.",
        duration: "11 Months",
        area: "12,000 m²",
        shortDesc: "Pre-engineered steel warehouse complex with heavy-duty loading docks.",
        fullDesc: "High-bay structural steel warehouse and temperature-controlled storage facility designed for rapid cargo turnaround, featuring laser-leveled industrial concrete floors and 16 hydraulic dock levelers.",
        highlights: [
            "Clear-span 14m structural steel frame",
            "Laser-screeded 300mm industrial slab",
            "16 hydraulic dock levelers & fire sprinklers",
        ],
        gradient: "linear-gradient(135deg, #0a2540 0%, #1b4d89 100%)",
        imageUrl: "/assets/images/website/hero-construction.jpg",
    },
    {
        id: "eastgate-medical-center",
        tag: "Commercial",
        status: "Completed",
        title: "Eastgate Specialist Medical Center",
        location: "Eastgate Avenue",
        client: "Eastgate Healthcare",
        duration: "14 Months",
        area: "8,200 m²",
        shortDesc: "6-floor hospital facility with sterile HVAC, medical gas piping, and imaging suites.",
        fullDesc: "Turnkey construction and specialized MEP fit-out of a modern 120-bed specialist hospital, including positive-pressure operating theaters, radiation-shielded radiology rooms, and redundant medical gas systems.",
        highlights: [
            "4 HEPA-filtered operating theaters",
            "Redundant medical oxygen & vacuum piping",
            "Lead-lined CT & MRI imaging suites",
        ],
        gradient: "linear-gradient(135deg, #0b2447 0%, #1e63c8 100%)",
        imageUrl: "/assets/images/website/site-engineering.jpg",
    },
    {
        id: "coastal-bridge-interchange",
        tag: "Infrastructure",
        status: "In Progress",
        title: "Coastal Bridge & Flyover",
        location: "Harbor Junction",
        client: "Ministry of Public Works",
        duration: "24 Months",
        area: "2.4 km",
        shortDesc: "Pre-stressed concrete flyover bridge easing urban port traffic congestion.",
        fullDesc: "Multi-span pre-stressed concrete flyover and grade-separated interchange engineered with deep pile foundations to handle continuous container-truck traffic.",
        highlights: [
            "Deep bored pile foundations (28m depth)",
            "Pre-stressed concrete box-girder spans",
            "Seismic expansion joints & LED deck lighting",
        ],
        gradient: "linear-gradient(135deg, #091d3e 0%, #164c96 100%)",
        imageUrl: "/assets/images/website/project-highway.jpg",
    },
];

export const TEAM_MEMBERS = [
    { name: "Eng. Abdirahman Farah", role: "Chief Executive & Civil Engineer", exp: "18+ Years" },
    { name: "Eng. Hodan Warsame", role: "Head of Architecture & BIM", exp: "14+ Years" },
    { name: "Eng. Mustafa Hassan", role: "Director of Site Operations", exp: "15+ Years" },
    { name: "Amina Yusuf", role: "Head of Costing & ERP Controls", exp: "11+ Years" },
];
