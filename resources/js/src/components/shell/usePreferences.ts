import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { IRootState } from "../../store";
import axiosInstance from "../../utils/axios";
import { updateUser } from "../../store/authSlice";
import { applyLanguageDocument, getLanguage, normalizeLang } from "../../lib/i18n";
import { LANGUAGES } from "./languages";

type Preferences = { theme?: string; language?: string; sidebarOrder?: import("../../lib/sidebar").SidebarOrder };

/** Theme and language of the signed-in user. They are saved on the user's account (users.preferences),
    so they follow the user to any computer. */
export function usePreferences() {
    const user = useSelector((state: IRootState) => state.auth.user);
    const preferences = ((user as { preferences?: Preferences } | null)?.preferences) || {};
    // The language last chosen on this computer; the account's saved one when this computer has none yet.
    const activeCode = normalizeLang(localStorage.getItem("construction-language") ?? preferences.language ?? getLanguage());
    const language = LANGUAGES.find(item => item.code === activeCode) ?? LANGUAGES[0];
    const storedTheme = localStorage.getItem("construction-theme");
    const theme = preferences.theme || (storedTheme === "light" || storedTheme === "dark" || storedTheme === "system" ? storedTheme : "system");
    const dispatch = useDispatch();

    useEffect(() => {
        applyLanguageDocument(activeCode);
    }, [activeCode]);

    const savePreference = (patch: Preferences) => {
        if (patch.language) applyLanguageDocument(normalizeLang(patch.language));
        if (!user) return;
        dispatch(updateUser({ ...user, preferences: { ...preferences, ...patch } } as typeof user));
        void axiosInstance.put("/auth/preferences", patch).catch(() => undefined);
    };
    const setLanguage = (item: { code: string }) => savePreference({ language: item.code });
    const setTheme = (next: "light" | "dark" | "system") => savePreference({ theme: next });
    const cycleTheme = () => savePreference({ theme: theme === "system" ? "light" : theme === "light" ? "dark" : "system" });
    return { user, language, theme, setLanguage, setTheme, cycleTheme };
}

/** Applies the theme to the page (<html data-theme>). */
export function useApplyTheme(theme: string) {
    useEffect(() => {
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        const applyTheme = () => {
            document.documentElement.dataset.theme = theme === "system"
                ? (media.matches ? "dark" : "light")
                : theme;
        };
        applyTheme();
        media.addEventListener("change", applyTheme);
        localStorage.setItem("construction-theme", theme);
        return () => media.removeEventListener("change", applyTheme);
    }, [theme]);
}
