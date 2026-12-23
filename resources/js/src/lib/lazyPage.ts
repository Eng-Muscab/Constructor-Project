import { ComponentType, lazy } from "react";

const RELOAD_KEY = "page-reload-at";

/**
 * Loads a page when it is first opened. After an update the page files get new names, so a tab
 * that was already open asks for files that are gone: reload once to pick up the new version.
 */
export const lazyPage = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) => lazy(async () => {
    try {
        return await load();
    } catch (error) {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
        if (Date.now() - last < 15_000) throw error;
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return new Promise<never>(() => undefined);
    }
});
