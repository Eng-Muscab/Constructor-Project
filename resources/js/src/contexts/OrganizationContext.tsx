import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { organizationApi } from '../services/organization';

export interface Organization {
    id?: number;
    name: string;
    tagline?: string | null;
    brand_display_mode?: 'logo' | 'name' | 'both' | null;
    founded_date?: string;
    logo_url?: string;
    logo_dark_url?: string;
    icon_url?: string;
    website_url?: string;
    email?: string;
    phone?: string;
    address?: string;
    city?: string;
    postal_code?: string;
    country?: string;
    brand_colors?: { primary?: string; secondary?: string; sidebar_active_bg?: string; sidebar_active_text?: string } | null;
    created_at?: string;
    updated_at?: string;
}

interface OrganizationContextType {
    organization: Organization | null;
    loading: boolean;
    error: string | null;
    setOrganization: (org: Organization) => void;
    updateOrganizationLogo: (logoUrl: string) => void;
    removeOrganizationLogo: () => void;
    updateOrganizationDarkLogo: (logoUrl: string) => void;
    removeOrganizationDarkLogo: () => void;
    updateOrganizationIcon: (iconUrl: string) => void;
    removeOrganizationIcon: () => void;
    loadOrganization: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(undefined);
const BRAND_CACHE_KEY = 'construction-brand-profile:v1';
const DEFAULT_BRAND = {
    primary: '#fe9f43',
    secondary: '#172033',
    sidebarActiveBg: '#fff0e6',
    sidebarActiveText: '#ff8a61',
};
const validColor = (value: string | undefined, fallback: string) => value && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const darkerColor = (hex: string) => `#${[1, 3, 5].map(start => Math.round(parseInt(hex.slice(start, start + 2), 16) * 0.88).toString(16).padStart(2, '0')).join('')}`;
const assetUrl = (url: string) => /^https?:\/\//i.test(url) || url.startsWith('/') ? url : `/${url}`;

const cachedOrganization = (): Organization | null => {
    try {
        const value = localStorage.getItem(BRAND_CACHE_KEY);
        return value ? JSON.parse(value) as Organization : null;
    } catch {
        return null;
    }
};

/** Same as useOrganization, but returns undefined outside the provider. */
export const useOptionalOrganization = () => useContext(OrganizationContext);

export const useOrganization = () => {
    const context = useContext(OrganizationContext);
    if (context === undefined) {
        throw new Error('useOrganization must be used within an OrganizationProvider');
    }
    return context;
};

interface OrganizationProviderProps {
    children: ReactNode;
}

export const OrganizationProvider: React.FC<OrganizationProviderProps> = ({ children }) => {
    const [organization, setOrganizationState] = useState<Organization | null>(cachedOrganization);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadOrganization = async () => {
        setLoading(true);
        try {
            const data = await organizationApi.getBranding();
            setOrganizationState(data);
            setError(null);
        } catch (error) {
            setError(error instanceof Error ? error.message : 'Failed to load organization branding');
        } finally {
            setLoading(false);
        }
    };

    // Load organization on mount
    useEffect(() => {
        loadOrganization();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setOrganization = (org: Organization) => {
        setOrganizationState(org);
        setError(null);
    };

    const updateOrganizationLogo = (logoUrl: string) => {
        if (organization) {
            setOrganizationState({ ...organization, logo_url: logoUrl });
        }
    };

    const removeOrganizationLogo = () => {
        if (organization) {
            setOrganizationState({ ...organization, logo_url: undefined });
        }
    };

    const updateOrganizationDarkLogo = (logoUrl: string) => {
        if (organization) {
            setOrganizationState({ ...organization, logo_dark_url: logoUrl });
        }
    };

    const removeOrganizationDarkLogo = () => {
        if (organization) {
            setOrganizationState({ ...organization, logo_dark_url: undefined });
        }
    };

    const updateOrganizationIcon = (iconUrl: string) => {
        if (organization) {
            setOrganizationState({ ...organization, icon_url: iconUrl });
        }
    };

    const removeOrganizationIcon = () => {
        if (organization) {
            setOrganizationState({ ...organization, icon_url: undefined });
        }
    };

    // Update favicon and page title when organization changes
    useEffect(() => {
        if (organization) {
            const colors = organization.brand_colors || {};
            const root = document.documentElement;
            const primary = validColor(colors.primary, DEFAULT_BRAND.primary);
            const primaryHover = darkerColor(primary);
            const secondary = validColor(colors.secondary, DEFAULT_BRAND.secondary);
            const activeBg = validColor(colors.sidebar_active_bg, DEFAULT_BRAND.sidebarActiveBg);
            const activeText = validColor(colors.sidebar_active_text, DEFAULT_BRAND.sidebarActiveText);
            root.style.setProperty("--primary", primary);
            root.style.setProperty("--primary-dark", primaryHover);
            root.style.setProperty("--primary-hover", primaryHover);
            root.style.setProperty("--primary-soft", activeBg);
            root.style.setProperty("--dp-primary", primary);
            root.style.setProperty("--dp-primary-hover", primaryHover);
            root.style.setProperty("--dp-accent", primary);
            root.style.setProperty("--dp-secondary", secondary);
            root.style.setProperty("--secondary", secondary);
            root.style.setProperty("--sidebar", secondary);
            root.style.setProperty("--nav", secondary);
            root.style.setProperty("--sidebar-active-bg", activeBg);
            root.style.setProperty("--sidebar-active-text", activeText);
            document.title = organization.name || 'Construction ERP';
            try { localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(organization)); } catch { /* storage unavailable */ }

            // Update favicon
            const updateFavicon = (iconUrl: string | null | undefined) => {
                // Remove all existing favicon links
                const existingLinks = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]');
                existingLinks.forEach(link => link.remove());

                if (iconUrl) {
                    // Determine MIME type based on file extension
                    let mimeType = 'image/x-icon';
                    const lowerUrl = iconUrl.toLowerCase();
                    if (lowerUrl.endsWith('.svg')) {
                        mimeType = 'image/svg+xml';
                    } else if (lowerUrl.endsWith('.png')) {
                        mimeType = 'image/png';
                    } else if (lowerUrl.endsWith('.jpg') || lowerUrl.endsWith('.jpeg')) {
                        mimeType = 'image/jpeg';
                    } else if (lowerUrl.endsWith('.gif')) {
                        mimeType = 'image/gif';
                    }

                    // Add new favicon
                    const link = document.createElement('link');
                    link.rel = 'icon';
                    link.type = mimeType;
                    link.href = assetUrl(iconUrl);
                    document.head.appendChild(link);

                    // Also add as shortcut icon for better browser compatibility
                    const shortcutLink = document.createElement('link');
                    shortcutLink.rel = 'shortcut icon';
                    shortcutLink.type = mimeType;
                    shortcutLink.href = assetUrl(iconUrl);
                    document.head.appendChild(shortcutLink);
                }
            };

            updateFavicon(organization.icon_url);
        }
    }, [organization]);

    const value: OrganizationContextType = {
        organization,
        loading,
        error,
        setOrganization,
        updateOrganizationLogo,
        removeOrganizationLogo,
        updateOrganizationDarkLogo,
        removeOrganizationDarkLogo,
        updateOrganizationIcon,
        removeOrganizationIcon,
        loadOrganization,
    };

    return (
        <OrganizationContext.Provider value={value}>
            {children}
        </OrganizationContext.Provider>
    );
};
