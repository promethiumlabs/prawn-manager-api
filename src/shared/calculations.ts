/**
 * Calculates Days of Culture (DOC) from stocking date to active date.
 * Clamps negative values to 0.
 * Formula: Math.max(0, Math.floor((Date.parse(date) - Date.parse(stocking)) / 86400000))
 */
export function calculateDoc(
  stockingDate: string | Date,
  recordDate: string | Date
): number {
  const stockingMs =
    typeof stockingDate === "string" ? Date.parse(stockingDate) : stockingDate.getTime();
  const recordMs =
    typeof recordDate === "string" ? Date.parse(recordDate) : recordDate.getTime();

  if (isNaN(stockingMs) || isNaN(recordMs)) {
    return 0;
  }

  return Math.max(0, Math.floor((recordMs - stockingMs) / 86400000));
}

export const doc = calculateDoc;

/**
 * Sums all feed quantities for a given record.
 * Handles numbers and numeric strings.
 */
export function sumFeed(quantities: Record<string, number | string>): number {
  return Object.values(quantities).reduce((acc: number, val) => {
    const num = Number(val);
    return acc + (isNaN(num) ? 0 : num);
  }, 0);
}

/**
 * Sums tray check quantities with floating-point roundoff mitigation (3 decimal places).
 */
export function sumTray(quantities: Record<string, number | string>): number {
  const sum = Object.values(quantities).reduce((acc: number, val) => {
    const num = Number(val);
    return acc + (isNaN(num) ? 0 : num);
  }, 0);
  return Math.round(sum * 1000) / 1000;
}
