import React, { useEffect, useState } from "react";

export type ModuleVisualKey =
    | "projects"
    | "employees"
    | "departments"
    | "clients"
    | "tasks"
    | "assets"
    | "inventory"
    | "reports";

export const MODULE_VISUALS: Record<ModuleVisualKey, { src: string; alt: string; badge: string }> = {
    projects: {
        src: "/assets/img/modules/projects.svg",
        alt: "Construction project buildings and tower crane",
        badge: "Projects",
    },
    employees: {
        src: "/assets/img/modules/employees.svg",
        alt: "Construction workforce and engineering team",
        badge: "Workforce",
    },
    departments: {
        src: "/assets/img/modules/departments.svg",
        alt: "Organizational departments structure",
        badge: "Departments",
    },
    clients: {
        src: "/assets/img/modules/clients.svg",
        alt: "Client profile and account management",
        badge: "Clients",
    },
    tasks: {
        src: "/assets/img/modules/tasks.svg",
        alt: "Departments and task checklist",
        badge: "Tasks & Scope",
    },
    assets: {
        src: "/assets/img/modules/assets.svg",
        alt: "Heavy machinery and equipment assets",
        badge: "Assets",
    },
    inventory: {
        src: "/assets/img/modules/inventory.svg",
        alt: "Warehouse materials and inventory stock",
        badge: "Inventory",
    },
    reports: {
        src: "/assets/img/modules/reports.svg",
        alt: "Business analytics and performance reports",
        badge: "Analytics",
    },
};

export const ModuleBannerVisual: React.FC<{ moduleKey: ModuleVisualKey; title?: string; subtitle?: string }> = ({
    moduleKey,
    title,
    subtitle,
}) => {
    const visual = MODULE_VISUALS[moduleKey];
    return (
        <div className="module-visual-banner" aria-label={visual.alt}>
            <div className="module-visual-banner__media">
                <img src={visual.src} alt={visual.alt} loading="lazy" decoding="async" width={150} height={100} />
            </div>
            {(title || subtitle) && (
                <div className="module-visual-banner__copy">
                    <span className="module-visual-banner__badge">{visual.badge}</span>
                    {title && <strong>{title}</strong>}
                    {subtitle && <p>{subtitle}</p>}
                </div>
            )}
        </div>
    );
};

export const RecordThumbnail: React.FC<{
    src?: string | null;
    fallbackSrc: string;
    alt: string;
    variant?: "project" | "square";
}> = ({ src, fallbackSrc, alt, variant = "square" }) => {
    const [currentSrc, setCurrentSrc] = useState(src || fallbackSrc);

    useEffect(() => {
        setCurrentSrc(src || fallbackSrc);
    }, [src, fallbackSrc]);

    return (
        <span className={`record-thumb record-thumb--${variant}`}>
            <img
                src={currentSrc}
                alt={alt}
                loading="lazy"
                decoding="async"
                onError={() => {
                    if (currentSrc !== fallbackSrc) setCurrentSrc(fallbackSrc);
                }}
            />
        </span>
    );
};
