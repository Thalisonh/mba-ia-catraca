import { randomInt } from 'node:crypto';

// Sem caracteres ambíguos (0/O, 1/I/L) e sem Z.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXY23456789';

export function generateTicketCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}
