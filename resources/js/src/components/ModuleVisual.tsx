import React, { ChangeEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import Icon from "./Icon";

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
        alt: "Work categories and task checklist",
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

export function resolveResourceVisualKey(resource: string): ModuleVisualKey | null {
    switch (resource) {
        case "projects":
            return "projects";
        case "employees":
        case "positions":
        case "subcontractors":
            return "employees";
        case "departments":
            return "departments";
        case "customers":
        case "suppliers":
            return "clients";
        case "work-categories":
            return "tasks";
        case "equipment":
            return "assets";
        case "materials":
        case "material-categories":
        case "warehouses":
            return "inventory";
        default:
            return null;
    }
}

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

export type ImageUploadValue = {
    preview: string;
    file?: File | null;
    removed?: boolean;
};

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;

export const ImageUploadField: React.FC<{
    label?: string;
    value: ImageUploadValue;
    fallbackSrc: string;
    onChange: (next: ImageUploadValue) => void;
}> = ({ label = "Image / Photo", value, fallbackSrc, onChange }) => {
    const inputRef = useRef<HTMLInputElement>(null);

    const handlePick = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            toast.error("Please choose an image file (PNG, JPG, WEBP, or SVG).");
            return;
        }
        if (file.size > MAX_IMAGE_SIZE) {
            toast.error("Image must be 2 MB or smaller.");
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            onChange({ preview: String(reader.result || ""), file, removed: false });
        };
        reader.readAsDataURL(file);
    };

    return (
        <div className="field full record-image-upload">
            <span>{label}</span>
            <div className="record-image-upload__box">
                <div className="record-image-upload__preview">
                    <img
                        src={value.preview || fallbackSrc}
                        alt={label}
                        onError={(e) => {
                            if (e.currentTarget.src !== fallbackSrc) e.currentTarget.src = fallbackSrc;
                        }}
                    />
                </div>
                <div className="record-image-upload__actions">
                    <p>{value.file ? value.file.name : value.preview ? "Uploaded image" : "Using default placeholder"}</p>
                    <div className="record-image-upload__buttons">
                        <button type="button" className="btn btn-light" onClick={() => inputRef.current?.click()}>
                            <Icon name="upload" size={14} /> {value.preview ? "Change Image" : "Upload Image"}
                        </button>
                        {value.preview && (
                            <button
                                type="button"
                                className="btn btn-light record-image-upload__remove"
                                onClick={() => onChange({ preview: "", file: null, removed: true })}
                            >
                                <Icon name="delete" size={14} /> Remove
                            </button>
                        )}
                    </div>
                </div>
                <input ref={inputRef} type="file" accept="image/*" hidden onChange={handlePick} />
            </div>
        </div>
    );
};
