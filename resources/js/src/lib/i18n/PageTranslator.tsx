import { useEffect } from "react";
import { lookupPhrase, useT, type LangCode } from ".";

/**
 * Shows the whole app in the chosen language without every screen calling tr().
 * It watches the page and replaces any text, placeholder, title or aria-label that is a known English phrase
 * (lib/i18n/dictionaries) with its translation; switching back to English puts the original text back.
 * What people type (input values) and anything inside [data-no-translate] is never touched, and text that is not
 * in the dictionary (names, numbers, records) stays as it is.
 */

const ATTRIBUTES = ["placeholder", "title", "aria-label"] as const;
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE", "NOSCRIPT"]);

/** The English text of each text node we translated, and what we put there, so React's own updates can be told apart. */
const textState = new WeakMap<Text, { english: string; shown: string }>();
const attributeState = new WeakMap<Element, Partial<Record<(typeof ATTRIBUTES)[number], { english: string; shown: string }>>>();

/**
 * The breakdown parts are named in Somali (they come from config/construction.php and the database).
 * In English they show their English trade name, wherever they appear ("Add Faryamo" → "Add Formwork").
 */
const ENGLISH_PART_NAMES: Record<string, string> = {
    "Faryamo": "Formwork",
    "Feyrole": "Steel Fixing",
    "Tubiste": "Plumbing",
    "Korontiste": "Electrical",
    "Mutuleeliste": "Tiling",
    "Rinjiile": "Painting",
};
const PART_NAME_PATTERN = new RegExp(`\\b(${Object.keys(ENGLISH_PART_NAMES).join("|")})\\b`, "g");
export const toEnglishNames = (text: string): string | undefined => {
    const result = text.replace(PART_NAME_PATTERN, name => ENGLISH_PART_NAMES[name]);
    return result === text ? undefined : result;
};

/** "Add Batuuto" → "Ku dar Batuuto": a verb in front of a word the dictionary knows, or of a name. */
const VERBS: [RegExp, string][] = [
    [/^Add\s+(.+)$/i, "Ku dar"], [/^Edit\s+(.+)$/i, "Wax ka beddel"], [/^Delete\s+(.+)$/i, "Tirtir"],
    [/^Select\s+(.+)$/i, "Dooro"], [/^Search\s+(.+)$/i, "Raadi"], [/^All\s+(.+)$/i, "Dhammaan"],
];

/** Sentences with an amount, a name or a count inside. `word` translates a part when the dictionary knows it. */
const SENTENCES: [RegExp, (match: RegExpExecArray, word: (text: string) => string) => string][] = [
    [/^(.+) has only (.+) left of its (.+)\. This adds (.+), which is (.+) too much\. An admin must approve extra money first\.$/, (m, word) => `${word(m[1])} waxaa ka haray ${m[2]} oo keliya ${m[3]}. Kani wuxuu ku darayaa ${m[4]}, taasoo ${m[5]} ka badan. Maamulaha ayaa marka hore ansixinaya lacag dheeraad ah.`],
    [/^(.+) has used all of its (.+), so (.+) more cannot be added\. An admin must approve extra money first\.$/, (m, word) => `${word(m[1])} wuu wada isticmaalay ${m[2]}, markaa ${m[3]} kale laguma dari karo. Maamulaha ayaa marka hore ansixinaya lacag dheeraad ah.`],
    [/^(.+) has no money yet, because this project has no contract amount\. Enter the contract amount first\.$/, (m, word) => `${word(m[1])} wali lacag ma laha, sababtoo ah mashruucu ma laha qiime qandaraas. Marka hore geli qiimaha qandaraaska.`],
    [/^(\d[\d,]*) employees? without a salary in these dates not shown\.$/, m => `${m[1]} shaqaale ah oo aan mushahar ku lahayn taariikhahan lama muujin.`],
    [/^Total for (\d[\d,]*) workers?$/, m => `Wadarta ${m[1]} shaqaale`],
    [/^From the money of (.+) on (.+)$/, m => `Lacagta ${m[1]} ee ${m[2]}`],
    [/^(\S+) of (\S+)$/, m => /\d/.test(m[1]) && /\d/.test(m[2]) ? `${m[1]} ka mid ah ${m[2]}` : m[0]],
    [/^(.+) of it to the workers$/, m => `${m[1]} waxay gaartay shaqaalaha`],
    [/^(.+) of it is owed to the workers$/, m => `${m[1]} waxaa lagu leeyahay shaqaalaha`],
    [/^(\d[\d,]*) work lines?$/, m => `${m[1]} shaqo`],
    [/^Pay (\d[\d,]*) Workers$/, m => `Bixi ${m[1]} Shaqaale`],
    [/^(\d[\d,]*) days absent$/, m => `${m[1]} maalmood oo maqnaansho ah`],
    [/^to (\d[\d,]*) employees?$/, m => `${m[1]} shaqaale ah`],
    [/^No more costs can be added to (.+) until extra money is approved\.$/, (m, word) => `Kharash kale laguma dari karo ${word(m[1])} ilaa lacag dheeraad ah la ansixiyo.`],
    [/^Extra amount \((.+)\) \*$/, m => `Qaddarka dheeraadka ah (${m[1]}) *`],
    [/^Sub-structure and Super-structure share the (.+)% of Structural\.$/, m => `Qaybta hoose iyo qaybta sare waxay wadaagaan ${m[1]}% ee Qaab-dhismeedka.`],
    [/^(.+)% of the contract$/, m => `${m[1]}% qandaraaska`],
    [/^You need the "(.+)" permission\.$/, m => `Waxaad u baahan tahay oggolaanshaha "${m[1]}".`],
    [/^(.+)% of all expenses$/, m => `${m[1]}% dhammaan kharashyada`],
    [/^Includes (.+) extra$/, m => `Waxaa ku jira ${m[1]} dheeraad ah`],
    [/^(\S*\d[\d,.]*) left$/, m => `${m[1]} ayaa haray`],
    [/^Cancel payment (.+) of (.+)\? The money will be owed again\.$/, m => `Ma joojinaysaa lacag bixinta ${m[1]} ee ${m[2]}? Lacagta mar kale ayaa la isku lahaan doonaa.`],
    [/^Cancelled by (.+), (.+)$/, m => `Waxaa joojiyay ${m[1]}, ${m[2]}`],
    [/^The amount is more than what is left to pay \((.+)\)\.$/, m => `Lacagtu way ka badan tahay haraaga la bixinayo (${m[1]}).`],
    [/^(.+) already has (.+) paid, so its total cannot be less than that\.$/, m => `${m[1] === "This work" ? "Shaqadan" : m[1]} hore ayaa ${m[2]} looga bixiyay, markaa wadarteedu kama yaraan karto.`],
    [/^(.+) used$/, m => `${m[1]} la isticmaalay`],
    [/^(\d[\d,]*) engineers? on this project$/, m => `${m[1]} injineer ayaa mashruucan ku jira`],
    [/^(.+) is already registered with this phone number\.$/, m => `${m[1]} ayaa hore loogu diiwaangeliyay lambarkan.`],
    [/^Remove (.+) from this project\? Work already entered for them stays\.$/, m => `Ma ka saartaa ${m[1]} mashruucan? Shaqada hore loogu geliyay way sii jiraysaa.`],
    [/^Added contract (\d+)$/, m => `Qandaraaska lagu daray ${m[1]}`],
    [/^Edit (\d+)(?:st|nd|rd|th) Floor$/, m => `Wax ka beddel dabaqa ${m[1]}aad`],
    [/^(.+) still to receive$/, m => `${m[1]} ayaa weli la sugayaa`],
    [/^(.+) left of the contract$/, m => `${m[1]} ayaa ka haray qandaraaska`],
    [/^(.+) over the contract$/, m => `${m[1]} ayaa ka badan qandaraaska`],
    [/^Nothing entered for (.+) yet\.$/, m => `Wali waxba laguma gelin ${m[1]}.`],
    [/^Nothing inside (.+) yet\.$/, m => `Wali waxba kuma jiraan ${m[1]}.`],
    [/^No (.+) parts yet\.$/, (m, word) => `Wali qaybo ${word(m[1])} ah ma jiraan.`],
    [/^Back to (.+)$/, (m, word) => `Ku noqo ${word(m[1])}`],
    [/^(.+) Details$/, (m, word) => `Faahfaahinta ${word(m[1])}`],
    [/^Review (.+) information and records\.$/, (m, word) => `Dib u eeg macluumaadka iyo diiwaannada ${word(m[1])}.`],
    [/^Total (.+)$/, (m, word) => `Wadarta ${word(m[1])}`],
    [/^Are you sure you want to delete (.+)\?$/, m => `Ma hubtaa inaad tirtirto ${m[1]}?`],
    [/^(\d[\d,]*) expenses?$/, m => `${m[1]} kharash`],
    [/^Subtotal (.+)$/, m => `Wadar-hoosaad ${m[1]}`],
    [/^(\d+)(?:st|nd|rd|th) Floor$/, m => `Dabaqa ${m[1]}aad`],
    [/^(.+) (\d+%)$/, (m, word) => `${word(m[1])} ${m[2]}`],
];

/**
 * Only whole phrases the dictionary knows are translated, so a screen never shows half English, half Somali.
 * "Name *", "Total:" and "e.g. Cement" keep their mark; "Add <part name>" translates the verb and keeps the name.
 */
const translateWhole = (text: string, lang: LangCode): string | undefined => {
    if (lang === "en") return toEnglishNames(text);
    const direct = lookupPhrase(lang, text);
    if (direct) return direct;
    const marked = /^(.*?)(\s*\*|:)$/.exec(text);
    if (marked && marked[1]) {
        const base = translateWhole(marked[1], lang);
        return base && base + marked[2];
    }
    const example = /^e\.g\.\s+(.+)$/i.exec(text);
    if (example) return `tusaale ${translateWhole(example[1], lang) ?? example[1]}`;
    // "Structural 50% · Finishing 0%": each piece on its own.
    if (text.includes(" · ")) {
        const pieces = text.split(" · ").map(piece => translateWhole(piece, lang) ?? (/[A-Za-z]{2}/.test(piece) ? undefined : piece));
        return pieces.every(Boolean) ? pieces.join(" · ") : undefined;
    }
    for (const [pattern, build] of SENTENCES) {
        const match = pattern.exec(text);
        if (match) return build(match, part => translateWhole(part, lang) ?? part);
    }
    for (const [pattern, verb] of VERBS) {
        const match = pattern.exec(text);
        // A capitalised single name (a part such as Batuuto) is kept as it is; other words must be known.
        if (match) {
            const object = translateWhole(match[1], lang) ?? (/^[A-Z][\w'’-]*( [A-Z][\w'’-]*)?$/.test(match[1]) ? match[1] : undefined);
            return object && `${verb} ${object}`;
        }
    }
    return undefined;
};

const translatePhrase = (text: string, lang: LangCode): string => {
    const trimmed = text.trim();
    if (!trimmed || !/[A-Za-z]{2}/.test(trimmed)) return text;
    const result = translateWhole(trimmed, lang);
    if (!result) return text;
    const lead = text.slice(0, text.indexOf(trimmed));
    return lead + result + text.slice(lead.length + trimmed.length);
};

const skipped = (element: Element | null): boolean => {
    for (let node = element; node; node = node.parentElement) {
        if (SKIP.has(node.tagName) || node.hasAttribute("data-no-translate") || (node as HTMLElement).isContentEditable) return true;
    }
    return false;
};

const translateTextNode = (node: Text, lang: LangCode) => {
    const current = node.nodeValue ?? "";
    const known = textState.get(node);
    // React changed the text since we last translated it: that is the new English.
    const english = known && known.shown === current ? known.english : current;
    if (skipped(node.parentElement)) return;
    const shown = translatePhrase(english, lang);
    if (shown !== current) node.nodeValue = shown;
    textState.set(node, { english, shown });
};

const translateAttributes = (element: Element, lang: LangCode) => {
    if (skipped(element)) return;
    const states = attributeState.get(element) ?? {};
    for (const name of ATTRIBUTES) {
        const current = element.getAttribute(name);
        if (current === null) continue;
        const known = states[name];
        const english = known && known.shown === current ? known.english : current;
        const shown = translatePhrase(english, lang);
        if (shown !== current) element.setAttribute(name, shown);
        states[name] = { english, shown };
    }
    attributeState.set(element, states);
};

const translateTree = (root: Node, lang: LangCode) => {
    if (root.nodeType === Node.TEXT_NODE) return translateTextNode(root as Text, lang);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    const element = root as Element;
    translateAttributes(element, lang);
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === Node.TEXT_NODE) translateTextNode(node as Text, lang);
        else translateAttributes(node as Element, lang);
    }
};

export default function PageTranslator() {
    const { lang } = useT();

    useEffect(() => {
        translateTree(document.body, lang);

        const observer = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                if (mutation.type === "characterData") translateTextNode(mutation.target as Text, lang);
                else if (mutation.type === "attributes") translateAttributes(mutation.target as Element, lang);
                else mutation.addedNodes.forEach(node => translateTree(node, lang));
            }
        });
        observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRIBUTES] });
        return () => observer.disconnect();
    }, [lang]);

    return null;
}
