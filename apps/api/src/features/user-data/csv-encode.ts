// Pure RFC 4180 CSV encoding: Excel-friendly BOM and CRLF, and formula-injection defence.

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

const field = (value: string, numeric: boolean) => {
  const safe = numeric || !FORMULA_START.test(value) ? value : `'${value}`;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/**
 * Encodes a header and rows as a UTF-8 CSV with BOM, RFC 4180 quoting and formula prefixes.
 * Columns listed in `numericColumns` are exempt from the formula prefix (signed amounts).
 */
export function encodeCsv(
  header: readonly string[],
  rows: readonly (readonly string[])[],
  numericColumns: readonly number[] = [],
): string {
  const numeric = new Set(numericColumns);
  const line = (cells: readonly string[]) => cells.map((cell, index) => field(cell, numeric.has(index))).join(',');
  const lines = [line(header), ...rows.map(line)];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
