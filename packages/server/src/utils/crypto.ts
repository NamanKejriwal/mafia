import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SESSION_TOKEN_BYTES,
  sanitizeDisplayName,
} from '@mafia/shared';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

export function generateRoomCode(
  existingCodes: { has(code: string): boolean },
  maxAttempts = 100,
): string {
  const alphabetLength = ROOM_CODE_ALPHABET.length;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[randomInt(alphabetLength)];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error(`Failed to generate unique room code after ${maxAttempts} attempts`);
}

export function generateSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function verifyToken(token: string, storedHash: string): boolean {
  if (!token || !SHA256_HEX_RE.test(storedHash)) {
    return false;
  }
  const actualBuf = createHash('sha256').update(token, 'utf8').digest();
  const expectedBuf = Buffer.from(storedHash, 'hex');
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function normalizeDisplayName(name: string): string {
  return sanitizeDisplayName(name).toLowerCase();
}
