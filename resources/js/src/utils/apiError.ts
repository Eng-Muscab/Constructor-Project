export const apiError = (error: unknown): string => {
    const response = error as { message?: string; errors?: Record<string, string[]> };
    const first = response?.errors && Object.values(response.errors)[0]?.[0];
    return first || response?.message || "The server could not save this change.";
};
