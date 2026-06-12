/**
 * Normalize nickname -> only lowercase letters, no spaces or special characters.
 * Example: "Ibu Siti" -> "ibusiti" | "Ahmad Fauzi" -> "ahmadfauzi"
 */
export function normalizeNickname(nickname: string): string {
  return nickname
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")  // Remove accents
    .replace(/[^a-z]/g, "")           // Keep only a-z
    .trim();
}

/**
 * Extract digits 5 to 12 from NIK KTP (1-indexed, total 8 digits).
 * NIK: 3 2 0 1 | 2 3 4 5 6 7 8 9 | 0 0 0 1
 * Index: [4..11] (5th to 12th characters)
 * Example NIK "3201234567890001" -> "23456789"
 */
export function extractNikDigits(nik: string): string {
  const cleaned = nik.replace(/\D/g, ""); // Keep only digits
  if (cleaned.length < 12) {
    // Fallback if NIK is too short: pad it and slice
    return cleaned.padEnd(8, "0").slice(0, 8);
  }
  return cleaned.slice(4, 12); // Index 4 to 11 (8 digits)
}

/**
 * Generate PPPoE credentials (username and password are identical)
 */
export function generatePppoeCredentials(nickname: string, nik: string): {
  username: string;
  password: string;
} {
  const nickPart = normalizeNickname(nickname);
  const nikPart = extractNikDigits(nik);
  const username = `${nickPart}${nikPart}`;
  return { username, password: username };
}
