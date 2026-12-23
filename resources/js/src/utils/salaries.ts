export const SALARY_TYPES = [
    { label: "Daily", value: "daily" },
    { label: "Weekly", value: "weekly" },
    { label: "Monthly", value: "monthly" },
];

export const salaryTypeLabel = (type: unknown): string => SALARY_TYPES.find(({ value }) => value === type)?.label ?? "";
