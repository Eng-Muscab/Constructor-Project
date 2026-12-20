export type ThemeMode = "light" | "dark";

const HEX_RE = /^#([0-9a-f]{6})$/i;

export const isValidHex = (value?: string | null): value is string =>
    typeof value === "string" && HEX_RE.test(value.trim());

const hexToRgb = (hex: string): [number, number, number] => {
    const clean = hex.trim().replace("#", "");
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
    ];
};

const rgbToHex = (r: number, g: number, b: number): string =>
    `#${[r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;

const channelLuminance = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

export const relativeLuminance = (hex: string): number => {
    const [r, g, b] = hexToRgb(hex);
    return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
};

export const contrastRatio = (hexA: string, hexB: string): number => {
    const l1 = relativeLuminance(hexA);
    const l2 = relativeLuminance(hexB);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
};

/** Picks white or near-black text for maximum WCAG contrast against a background. */
export const pickOnColor = (bgHex: string): string => {
    const whiteContrast = contrastRatio(bgHex, "#FFFFFF");
    const darkContrast = contrastRatio(bgHex, "#0F172A");
    return whiteContrast >= darkContrast ? "#FFFFFF" : "#0F172A";
};

const mixRgb = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];

/**
 * Derives a display-safe tone when a saved brand color has insufficient contrast
 * against its surface, without mutating the admin's saved value.
 */
export const ensureContrastTone = (
    colorHex: string,
    againstHex: string,
    minRatio = 4.5
): { display: string; adjusted: boolean; ratio: number } => {
    const initialRatio = contrastRatio(colorHex, againstHex);
    if (initialRatio >= minRatio) {
        return { display: colorHex.toUpperCase(), adjusted: false, ratio: initialRatio };
    }

    const base = hexToRgb(colorHex);
    const target: [number, number, number] = relativeLuminance(againstHex) > 0.5 ? [15, 23, 42] : [248, 250, 252];

    for (let step = 1; step <= 20; step++) {
        const candidate = rgbToHex(...mixRgb(base, target, step / 20));
        if (contrastRatio(candidate, againstHex) >= minRatio) {
            return { display: candidate, adjusted: true, ratio: initialRatio };
        }
    }

    return { display: rgbToHex(...target), adjusted: true, ratio: initialRatio };
};

export const darkenHex = (hex: string, factor = 0.86): string => {
    const [r, g, b] = hexToRgb(hex);
    return rgbToHex(r * factor, g * factor, b * factor);
};

export const hexToRgba = (hex: string, alpha: number): string => {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const SURFACE_BY_THEME: Record<ThemeMode, { bg: string; surface: string; sidebar: string }> = {
    light: { bg: "#F4F6F9", surface: "#FFFFFF", sidebar: "#FFFFFF" },
    dark: { bg: "#0B1120", surface: "#111827", sidebar: "#0F172A" },
};
