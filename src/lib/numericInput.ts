export function sanitizeIntegerInput(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function parseIntegerInput(raw: string, fallback = 0): number {
  const cleaned = sanitizeIntegerInput(raw);
  if (!cleaned) return fallback;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
