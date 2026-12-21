export type BusinessDocumentSortOrder = "newest" | "oldest";

export function parseBusinessDocumentDateRange(from: string, to: string) {
  const isValidDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
    return { ok: false as const, error: "Choose valid document dates." };
  }
  if (from && to && from > to) {
    return { ok: false as const, error: "The document date range is invalid." };
  }
  return { ok: true as const, from, to };
}

export function parseBusinessDocumentSortOrder(value: string): BusinessDocumentSortOrder | null {
  if (value === "newest" || value === "oldest") return value;
  return null;
}
