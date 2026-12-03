/**
 * Normalisasi nomor WhatsApp Indonesia ke format kanonik "628..."
 * Contoh:
 *   "0812-3456-7890"  -> "6281234567890"
 *   "+62 812 3456 7890" -> "6281234567890"
 *   "6281234567890"   -> "6281234567890"
 *   "81234567890"     -> "6281234567890"
 */
export function normalizeIndonesianWhatsapp(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return "";
  }

  let normalized = digits;
  if (normalized.startsWith("0")) {
    normalized = "62" + normalized.slice(1);
  } else if (normalized.startsWith("8")) {
    normalized = "62" + normalized;
  } else if (normalized.startsWith("0062")) {
    normalized = "62" + normalized.slice(4);
  }

  return normalized;
}

export function isValidIndonesianWhatsapp(input: string): boolean {
  const normalized = normalizeIndonesianWhatsapp(input);
  // Nomor HP Indonesia: 628 + 7 s.d. 12 digit (total 10-15 digit)
  return /^628[0-9]{7,12}$/.test(normalized);
}

/**
 * Normalisasi identifier login (email lowercase atau nomor WhatsApp kanonik).
 */
export function normalizeLoginIdentifier(input: string): string {
  const trimmed = input.trim();
  if (trimmed.includes("@")) {
    return trimmed.toLowerCase();
  }
  const normalizedWa = normalizeIndonesianWhatsapp(trimmed);
  return normalizedWa || trimmed.toLowerCase();
}
