import { randomInt } from 'crypto';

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

const PASSWORD_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'; // no ambiguous 0/o/1/l

/** Random PPPoE password (default 10 characters, ~50 bits). */
export function generatePppoePassword(length = 10): string {
  let out = '';
  for (let i = 0; i < length; i++) out += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  return out;
}

/**
 * Generate PPPoE credentials. The username stays human-readable (nickname +
 * NIK digits); the password is random. It used to equal the username, which
 * made every account's password derivable from the customer's name and NIK.
 */
export function generatePppoeCredentials(nickname: string, nik: string): {
  username: string;
  password: string;
} {
  const nickPart = normalizeNickname(nickname);
  const nikPart = extractNikDigits(nik);
  const username = `${nickPart}${nikPart}`;
  return { username, password: generatePppoePassword() };
}
