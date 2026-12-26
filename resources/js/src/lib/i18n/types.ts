export type LangCode = "en" | "ar" | "so";

/** The app is offered in English and Somali. */
export const normalizeLang = (code?: string | null): LangCode =>
    code === "so" ? "so" : "en";

export const isRtlLang = (code: LangCode): boolean => code === "ar";
