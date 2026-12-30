// Shared spreadsheet types.

export type Cell = string | number | null | undefined;
export type Sheet = { headers: string[]; rows: Cell[][]; /** Headings and totals, printed bold (PDF and print). */ isBold?: (row: Cell[]) => boolean; landscape?: boolean };
export type ParsedRow = Record<string, string>;
