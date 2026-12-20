import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { organizationApi } from '../services/organization';
import {
    darkenHex,
    ensureContrastTone,
    hexToRgba,
    isValidHex,
    pickOnColor,
    SURFACE_BY_THEME,
    ThemeMode,
} from '../utils/colorContrast';

export interface Organization {
    id?: number;
    name: string;
    tagline?: string | null;
    brand_display_mode?: 'logo' | 'name' | 'both' | null;
    founded_date?: string;
    logo_url?: string | null;
    logo_dark_url?: string | null;
    icon_url?: string | null;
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
const validColor = (value: string | undefined, fallback: string) => (isValidHex(value) ? value.trim().toUpperCase() : fallback);
const assetUrl = (url: string) => /^https?:\/\//i.test(url) || url.startsWith('/') ? url : `/${url}`;

const cleanMediaUrl = (value: string | null | undefined): string | null => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;
    return trimmed;
};

const normalizeOrganization = (org: Organization): Organization => ({
    ...org,
    logo_url: cleanMediaUrl(org.logo_url),
    logo_dark_url: cleanMediaUrl(org.logo_dark_url),
    icon_url: cleanMediaUrl(org.icon_url),
});

const cachedOrganization = (): Organization | null => {
    try {
        const value = localStorage.getItem(BRAND_CACHE_KEY);
        return value ? normalizeOrganization(JSON.parse(value) as Organization) : null;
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
            setOrganizationState(normalizeOrganization(data));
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
        setOrganizationState(normalizeOrganization(org));
        setError(null);
    };

    const updateOrganizationLogo = (logoUrl: string) => {
        setOrganizationState(prev => prev ? { ...prev, logo_url: cleanMediaUrl(logoUrl) } : prev);
    };

    const removeOrganizationLogo = () => {
        setOrganizationState(prev => prev ? { ...prev, logo_url: null } : prev);
    };

    const updateOrganizationDarkLogo = (logoUrl: string) => {
        setOrganizationState(prev => prev ? { ...prev, logo_dark_url: cleanMediaUrl(logoUrl) } : prev);
    };

    const removeOrganizationDarkLogo = () => {
        setOrganizationState(prev => prev ? { ...prev, logo_dark_url: null } : prev);
    };

    const updateOrganizationIcon = (iconUrl: string) => {
        setOrganizationState(prev => prev ? { ...prev, icon_url: cleanMediaUrl(iconUrl) } : prev);
    };

    const removeOrganizationIcon = () => {
        setOrganizationState(prev => prev ? { ...prev, icon_url: null } : prev);
    };

    // Update theme brand CSS variables, favicon and page title when organization or theme changes
    useEffect(() => {
        if (!organization) return;

        const applyBrandTokens = () => {
            const colors = organization.brand_colors || {};
            const root = document.documentElement;
            const activeTheme: ThemeMode = root.dataset.theme === 'dark' ? 'dark' : 'light';
            const surfaces = SURFACE_BY_THEME[activeTheme];

            const savedPrimary = validColor(colors.primary, DEFAULT_BRAND.primary);
            const savedSecondary = validColor(colors.secondary, DEFAULT_BRAND.secondary);
            const savedActiveBg = validColor(colors.sidebar_active_bg, DEFAULT_BRAND.sidebarActiveBg);
            const savedActiveText = validColor(colors.sidebar_active_text, DEFAULT_BRAND.sidebarActiveText);

            // Derive display-safe tones when a saved color has poor contrast on the active surface
            const safePrimary = ensureContrastTone(savedPrimary, surfaces.surface, 3.5).display;
            const onPrimary = pickOnColor(safePrimary);
            const primaryHover = darkenHex(safePrimary, 0.88);
            const safeSecondary = ensureContrastTone(savedSecondary, surfaces.surface, 3.5).display;
            const onSecondary = pickOnColor(safeSecondary);
            const safeActiveText = ensureContrastTone(savedActiveText, savedActiveBg, 4.5).display;

            root.style.setProperty("--primary", safePrimary);
            root.style.setProperty("--on-primary", onPrimary);
            root.style.setProperty("--primary-dark", primaryHover);
            root.style.setProperty("--primary-hover", primaryHover);
            root.style.setProperty("--primary-soft", savedActiveBg);
            root.style.setProperty("--focus-ring", hexToRgba(safePrimary, 0.35));
            root.style.setProperty("--dp-primary", safePrimary);
            root.style.setProperty("--dp-primary-hover", primaryHover);
            root.style.setProperty("--dp-accent", safePrimary);
            root.style.setProperty("--dp-secondary", safeSecondary);
            root.style.setProperty("--secondary", safeSecondary);
            root.style.setProperty("--on-secondary", onSecondary);
            root.style.setProperty("--sidebar-active-bg", savedActiveBg);
            root.style.setProperty("--sidebar-active-text", safeActiveText);
        };

        applyBrandTokens();
        const observer = new MutationObserver(applyBrandTokens);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

        document.title = organization.name || 'Construction ERP';
        try { localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(organization)); } catch { /* storage unavailable */ }

        // Update favicon
        const updateFavicon = (iconUrl: string | null | undefined) => {
            const existingLinks = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]');
            existingLinks.forEach(link => link.remove());

            if (iconUrl) {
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

                const link = document.createElement('link');
                link.rel = 'icon';
                link.type = mimeType;
                link.href = assetUrl(iconUrl);
                document.head.appendChild(link);

                const shortcutLink = document.createElement('link');
                shortcutLink.rel = 'shortcut icon';
                shortcutLink.type = mimeType;
                shortcutLink.href = assetUrl(iconUrl);
                document.head.appendChild(shortcutLink);
            }
        };

        updateFavicon(organization.icon_url);

        return () => observer.disconnect();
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
