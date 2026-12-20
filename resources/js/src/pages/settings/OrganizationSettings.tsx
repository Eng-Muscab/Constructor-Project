import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import DatePicker from "../../components/DatePicker";
import Icon from "../../components/Icon";
import { organizationApi, Organization as ApiOrganization } from "../../services/organization";
import { useOptionalOrganization } from "../../contexts/OrganizationContext";
import { apiError } from "../../utils/apiError";
import { contrastRatio, isValidHex, SURFACE_BY_THEME, ThemeMode } from "../../utils/colorContrast";

/** src: what is shown; upload: a newly chosen image waiting to be sent to the server. */
type Brand = { src: string; file: string; upload?: File };
type BrandColors = { primary: string; secondary: string; sidebar_active_bg: string; sidebar_active_text: string };
const DEFAULT_BRAND_COLORS: BrandColors = { primary: "#ff6b35", secondary: "#172033", sidebar_active_bg: "#fff0e6", sidebar_active_text: "#ff8a61" };
const validBrandColors = (colors: BrandColors) => Object.values(colors).every(value => /^#[0-9A-F]{6}$/i.test(value));
const normalizeBrandColors = (colors?: Partial<BrandColors> | null): BrandColors => ({
    primary: colors?.primary && /^#[0-9A-F]{6}$/i.test(colors.primary) ? colors.primary.toUpperCase() : DEFAULT_BRAND_COLORS.primary,
    secondary: colors?.secondary && /^#[0-9A-F]{6}$/i.test(colors.secondary) ? colors.secondary.toUpperCase() : DEFAULT_BRAND_COLORS.secondary,
    sidebar_active_bg: colors?.sidebar_active_bg && /^#[0-9A-F]{6}$/i.test(colors.sidebar_active_bg) ? colors.sidebar_active_bg.toUpperCase() : DEFAULT_BRAND_COLORS.sidebar_active_bg,
    sidebar_active_text: colors?.sidebar_active_text && /^#[0-9A-F]{6}$/i.test(colors.sidebar_active_text) ? colors.sidebar_active_text.toUpperCase() : DEFAULT_BRAND_COLORS.sidebar_active_text,
});
type Organization = {
    name: string; tagline: string; brandDisplayMode: "logo" | "name" | "both"; phone: string; email: string; founded: string; website: string; country: string;
    facebook: string; tiktok: string; instagram: string; city: string; address: string; postalCode: string;
    lightLogo: Brand; darkLogo: Brand; icon: Brand; banner: Brand;
    brandColors: BrandColors;
};

const DEFAULTS: Organization = {
    name: "", tagline: "", brandDisplayMode: "both", phone: "", email: "", founded: "", website: "", country: "",
    facebook: "", tiktok: "", instagram: "", city: "", address: "", postalCode: "",
    lightLogo: { src: "", file: "" }, darkLogo: { src: "", file: "" }, icon: { src: "", file: "" }, banner: { src: "", file: "" }, brandColors: DEFAULT_BRAND_COLORS,
};

const FIELDS: { key: keyof Organization; label: string; type?: string; required?: boolean; placeholder?: string }[] = [
    { key: "name", label: "Organization Name", required: true },
    { key: "tagline", label: "Brand Tagline", placeholder: "e.g. Project Management" },
    { key: "phone", label: "Phone", type: "tel" },
    { key: "email", label: "Email", type: "email" },
    { key: "founded", label: "Founded Date", type: "date" },
    { key: "website", label: "Website", type: "url", placeholder: "https://" },
    { key: "country", label: "Country" },
    { key: "facebook", label: "Facebook URL", type: "url" },
    { key: "instagram", label: "Instagram URL", type: "url" },
    { key: "tiktok", label: "TikTok URL", type: "url" },
    { key: "city", label: "City" },
    { key: "address", label: "Address" },
    { key: "postalCode", label: "Postal Code" },
];

const MAX_IMAGE = 2 * 1024 * 1024; // the server accepts images up to 2 MB

function BrandSlot({ label, value, dark, placeholder, onChange }: { label: string; value: Brand; dark?: boolean; placeholder?: string; onChange: (next: Brand) => void }) {
    const input = useRef<HTMLInputElement>(null);
    const pick = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/")) return void toast.error("Choose an image file (PNG, JPG or SVG)");
        if (file.size > MAX_IMAGE) return void toast.error("Image must be 2 MB or smaller");
        const reader = new FileReader();
        reader.onload = () => onChange({ src: String(reader.result), file: file.name, upload: file });
        reader.readAsDataURL(file);
    };
    return <div className="brand-slot">
        <span className={`brand-slot-preview ${dark ? "dark" : ""}`}>{value.src ? <img src={value.src} alt={label}/> : <span className="brand-empty"><Icon name="upload" size={18}/>{placeholder}</span>}</span>
        <div className="brand-slot-body">
            <b>{label}</b>
            <div className="brand-slot-row">
                <input readOnly value={value.file} aria-label={`${label} file`} onClick={() => input.current?.click()}/>
                {value.src && <button type="button" className="brand-remove" onClick={() => onChange({ src: "", file: "" })}><Icon name="delete" size={12}/> Remove</button>}
            </div>
            <button type="button" className="brand-upload" onClick={() => input.current?.click()}><Icon name="upload" size={14}/> Upload</button>
            <input ref={input} type="file" accept="image/*" hidden onChange={pick}/>
        </div>
    </div>;
}

const fileName = (url?: string | null) => (url || "").split("/").pop() || "";
const fromApi = (o: ApiOrganization & Record<string, any>): Organization => ({
    name: o.name || "", tagline: o.tagline || "", phone: o.phone || "", email: o.email || "", founded: (o.founded_date || "").slice(0, 10), website: o.website_url || "", country: o.country || "",
    brandDisplayMode: o.brand_display_mode || "both",
    facebook: o.facebook_url || "", tiktok: o.tiktok_url || "", instagram: o.instagram_url || "", city: o.city || "", address: o.address || "", postalCode: o.postal_code || "",
    lightLogo: { src: o.logo_url || "", file: fileName(o.logo_url) }, darkLogo: { src: o.logo_dark_url || "", file: fileName(o.logo_dark_url) }, icon: { src: o.icon_url || "", file: fileName(o.icon_url) }, banner: { src: o.banner_url || "", file: fileName(o.banner_url) }, brandColors: normalizeBrandColors(o.brand_colors),
});
const toApi = (o: Organization, includeBrandColors: boolean) => ({
    name: o.name.trim(), tagline: o.tagline.trim() || null, brand_display_mode: o.brandDisplayMode, phone: o.phone || null, email: o.email || null, founded_date: o.founded || null, website_url: o.website || null, country: o.country || null,
    facebook_url: o.facebook || null, tiktok_url: o.tiktok || null, instagram_url: o.instagram || null, city: o.city || null, address: o.address || null, postal_code: o.postalCode || null,
    ...(includeBrandColors ? { brand_colors: o.brandColors } : {}),
});
const comparable = (o: Organization) => JSON.stringify({ ...o, lightLogo: o.lightLogo.src, darkLogo: o.darkLogo.src, icon: o.icon.src, banner: o.banner.src });

/** Settings → Organization: identity, brand images and contact details (saved in the database). */
export default function OrganizationSettings() {
    const context = useOptionalOrganization();
    const [saved, setSaved] = useState<Organization>(DEFAULTS);
    const [draft, setDraft] = useState<Organization>(DEFAULTS);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [activeTheme, setActiveTheme] = useState<ThemeMode>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));

    useEffect(() => {
        const root = document.documentElement;
        const sync = () => setActiveTheme(root.dataset.theme === "dark" ? "dark" : "light");
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
        return () => observer.disconnect();
    }, []);

    const colorWarning = (key: keyof BrandColors): string | null => {
        const hex = draft.brandColors[key];
        if (!isValidHex(hex)) return null;
        const surface = SURFACE_BY_THEME[activeTheme].surface;
        if (key === "primary" || key === "secondary") {
            const ratio = contrastRatio(hex, surface);
            if (ratio < 3.5) {
                return `Low contrast (${ratio.toFixed(1)}:1) on ${activeTheme} surfaces; display tone auto-adjusted.`;
            }
        }
        if (key === "sidebar_active_text" && isValidHex(draft.brandColors.sidebar_active_bg)) {
            const ratio = contrastRatio(hex, draft.brandColors.sidebar_active_bg);
            if (ratio < 4.5) {
                return `Low contrast (${ratio.toFixed(1)}:1) on active bg; display text auto-adjusted.`;
            }
        }
        return null;
    };
    const dirty = comparable(draft) !== comparable(saved);
    const set = <K extends keyof Organization>(key: K, value: Organization[K]) => setDraft(current => ({ ...current, [key]: value }));
    const setColor = (key: keyof BrandColors, value: string) => {
        const normalized = value.toUpperCase();
        if (/^#[0-9A-F]{0,6}$/.test(normalized)) setDraft(current => ({ ...current, brandColors: { ...current.brandColors, [key]: normalized } }));
    };
    const colorInput = (key: keyof BrandColors) => /^#[0-9A-F]{6}$/.test(draft.brandColors[key]) ? draft.brandColors[key] : DEFAULT_BRAND_COLORS[key];
    const renderField = (field: typeof FIELDS[number]) => <label className="field" key={field.key}>
        <span>{field.label}{field.required && <i> *</i>}</span>
        {field.type === "date" ? (
            <DatePicker
                value={draft[field.key] as string}
                onChange={value => set(field.key, value as never)}
                placeholder="Select founded date"
                ariaLabel={field.label}
            />
        ) : (
            <input type={field.type || "text"} required={field.required} placeholder={field.placeholder} value={draft[field.key] as string} onChange={e => set(field.key, e.target.value as never)}/>
        )}
    </label>;

    const apply = (profile: ApiOrganization) => {
        const next = profile?.name ? fromApi(profile) : DEFAULTS;
        setSaved(next); setDraft(next);
    };
    useEffect(() => { organizationApi.getProfile().then(apply).catch(error => toast.error(apiError(error))).finally(() => setLoading(false)); }, []);

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!draft.name.trim()) return void toast.error("Organization name is required");
        if (busy) return;
        const colorsValid = validBrandColors(draft.brandColors);
        setBusy(true);
        try {
            await organizationApi.updateProfile(toApi(draft, colorsValid) as Partial<ApiOrganization>);
            // brand images: upload new ones, remove the ones taken away
            const images: [keyof Pick<Organization, "lightLogo" | "darkLogo" | "icon" | "banner">, (f: FormData) => Promise<unknown>, () => Promise<unknown>, string][] = [
                ["lightLogo", f => organizationApi.uploadLogo(f), () => organizationApi.removeLogo(), "logo"],
                ["darkLogo", f => organizationApi.uploadDarkLogo(f), () => organizationApi.removeDarkLogo(), "logo"],
                ["icon", f => organizationApi.uploadIcon(f), () => organizationApi.removeIcon(), "icon"],
                ["banner", f => organizationApi.uploadBanner(f), () => organizationApi.removeBanner(), "banner"],
            ];
            for (const [key, upload, remove, field] of images) {
                const brand = draft[key];
                if (brand.upload) {
                    const form = new FormData();
                    form.append(field, brand.upload);
                    await upload(form);
                } else if (!brand.src && saved[key].src) {
                    await remove();
                    if (key === "lightLogo") context?.removeOrganizationLogo();
                    if (key === "darkLogo") context?.removeOrganizationDarkLogo();
                    if (key === "icon") context?.removeOrganizationIcon();
                }
            }
            const profile = await organizationApi.getProfile();
            apply(profile);
            context?.setOrganization(profile);
            await context?.loadOrganization();
            if (colorsValid) toast.success("Organization profile saved");
            else toast.warning("Organization profile saved, but invalid brand colors were not saved.");
        } catch (error) { toast.error(apiError(error)); }
        finally { setBusy(false); }
    };

    return <form className="set-page clean-form" onSubmit={save}>
        <div className="set-head"><div><h2>Organization Settings</h2><p>Manage organization identity and contact information</p></div></div>
        <section className="set-card">
            <h3><Icon name="building" size={18}/> Organization Profile</h3>
            <div className="set-card-body">
                <h4>Brand Images</h4>
                <div className="brand-slots">
                    <BrandSlot label="Light Logo" value={draft.lightLogo} onChange={value => set("lightLogo", value)}/>
                    <BrandSlot label="Dark Logo" value={draft.darkLogo} dark onChange={value => set("darkLogo", value)}/>
                    <BrandSlot label="Icon / Favicon" value={draft.icon} placeholder="App icon" onChange={value => set("icon", value)}/>
                    <BrandSlot label="Website Banner" value={draft.banner} placeholder="Hero banner" onChange={value => set("banner", value)}/>
                </div>
                <div className="organization-brand-row">
                    {FIELDS.slice(0, 2).map(field => <label className="field" key={field.key}>
                            <span>{field.label}{field.required && <i> *</i>}</span>
                            <input type={field.type || "text"} required={field.required} placeholder={field.placeholder} value={draft[field.key] as string} onChange={e => set(field.key, e.target.value as never)}/>
                    </label>)}
                    <fieldset className="organization-brand-display">
                        <legend>Brand in sidebar</legend>
                        <div className="organization-brand-display-options">
                            {([
                                ["logo", "Logo only"],
                                ["name", "Name only"],
                                ["both", "Logo and name"],
                            ] as const).map(([value, label]) => <label className="organization-brand-display-option" key={value}>
                                <input type="radio" name="brand-display-mode" value={value} checked={draft.brandDisplayMode === value} onChange={() => set("brandDisplayMode", value)}/>
                                <span>{label}</span>
                            </label>)}
                        </div>
                    </fieldset>
                </div>
                <div className="set-grid">
                    {FIELDS.slice(2, 7).map(renderField)}
                </div>
                <div className="organization-social-row">
                    {FIELDS.slice(7, 10).map(renderField)}
                </div>
                <div className="set-grid">
                    {FIELDS.slice(10).map(renderField)}
                </div>
                <section className="organization-brand-colors">
                    <div className="organization-brand-colors-head"><div><b>Brand colors</b><span>Primary, secondary, and sidebar active colors for the app. Saved with the organization profile.</span></div></div>
                    <div className="organization-brand-color-grid">{([
                        ["primary", "Primary"], ["secondary", "Secondary"], ["sidebar_active_bg", "Sidebar active bg"], ["sidebar_active_text", "Sidebar active text"],
                    ] as [keyof BrandColors, string][]).map(([key, label]) => {
                        const warning = colorWarning(key);
                        return <label className="organization-brand-color" key={key}>
                            <span>{label}</span>
                            <div><input type="color" value={colorInput(key)} onChange={event => setColor(key, event.target.value)} aria-label={`${label} color`}/><input value={draft.brandColors[key]} maxLength={7} onChange={event => setColor(key, event.target.value)} aria-label={`${label} hex value`}/></div>
                            {warning && <small className="brand-color-warning" role="status">{warning}</small>}
                        </label>;
                    })}</div>
                </section>
            </div>
            <div className="set-card-foot">
                {dirty && <button type="button" className="btn btn-light" onClick={() => setDraft(saved)}>Discard</button>}
                <button className="btn btn-primary" disabled={!dirty || busy || loading}>{busy ? "Saving…" : "Save Changes"}</button>
            </div>
        </section>
    </form>;
}
