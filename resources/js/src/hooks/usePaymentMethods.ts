import { useEffect, useState } from "react";
import type { Choice } from "../components/SearchSelect";
import axiosInstance from "../utils/axios";
import { methodTypeLabel } from "../utils/paymentMethods";

type Method = { id: number; name: string; method_type: string; account_number: string | null };

/** Waafi and every other active payment method, for any form that records money. */
export function usePaymentMethods(enabled = true): Choice[] {
    const [choices, setChoices] = useState<Choice[]>([]);
    useEffect(() => {
        if (!enabled) return;
        let current = true;
        axiosInstance.get("/construction/payment-method-options").then(({ data }) => {
            if (current) setChoices((data.data as Method[]).map((method) => ({
                value: String(method.id),
                label: `${[method.name, method.account_number].filter(Boolean).join(" — ")} (${methodTypeLabel(method.method_type)})`,
            })));
        }).catch(() => undefined);
        return () => { current = false; };
    }, [enabled]);
    return choices;
}
