/**
 * Format numeric VND value with Vietnamese dot thousand separators (e.g. 850000 -> "850.000").
 * Returns empty string for null/undefined/blank input.
 */
export function formatVndDigits(value) {
  if (value === null || value === undefined || value === '') return '';
  let str = String(value).trim();
  if (!str) return '';
  // Normalize plain decimal representations from numeric fields (e.g. "350000.00" -> "350000")
  if (/^\d+\.\d+$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num)) {
      str = String(Math.round(num));
    }
  }
  const digits = str.replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.replace(/^0+(?=\d)/, '');
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Strip all non-digit characters from a formatted VND string (e.g. "850.000" -> "850000").
 */
export function parseVndDigits(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\D/g, '');
}
