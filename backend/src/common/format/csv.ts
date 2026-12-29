export type Cell = string | number | boolean | Date | null | undefined;

/**
 * RFC 4180 CSV with spreadsheet-injection protection: a cell that starts with
 * = + - @ (or a tab/CR) is prefixed with a single quote so Excel/Sheets shows
 * it as text instead of running it as a formula.
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : typeof value === 'bigint' ? String(value) : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv<T extends Record<string, unknown>>(rows: T[], columns: Array<{ key: keyof T & string; header: string }>): string {
  const head = columns.map((c) => csvCell(c.header)).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(r[c.key] as Cell)).join(','));
  return [head, ...body].join('\r\n') + '\r\n';
}
