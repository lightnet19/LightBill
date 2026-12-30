import { randomInt } from 'crypto';
import { pppoeUsername } from './pppoe-username';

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
  return { username: pppoeUsername(nickname, nik), password: generatePppoePassword() };
}
