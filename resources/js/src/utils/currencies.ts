import type { Choice } from "../components/SearchSelect";

const CURRENCIES: Choice[] = [
    { value: "USD", label: "USD - US Dollar", image: "/assets/img/currencies/usd.svg" },
    { value: "SOS", label: "SOS - Somali Shilling", image: "/assets/img/currencies/sos.svg" },
    { value: "EUR", label: "EUR - Euro", image: "/assets/img/currencies/eur.svg" },
];

/** Currency dropdown choices. A record saved in another currency keeps it as a choice. */
export const currencyChoices = (current?: unknown): Choice[] => {
    const code = String(current ?? "");
    return !code || CURRENCIES.some((currency) => currency.value === code) ? CURRENCIES : [...CURRENCIES, { value: code, label: code }];
};
