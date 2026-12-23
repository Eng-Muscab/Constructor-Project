export const METHOD_TYPES = [
    { label: "Cash", value: "cash" },
    { label: "Bank transfer", value: "bank" },
    { label: "Mobile money", value: "mobile" },
    { label: "Cheque", value: "cheque" },
];

export const methodTypeLabel = (type: unknown): string => METHOD_TYPES.find(({ value }) => value === type)?.label ?? "";
