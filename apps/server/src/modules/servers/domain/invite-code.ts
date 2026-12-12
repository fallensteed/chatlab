import { createHash } from 'node:crypto';

const CODE_BYTES = 16;
const HINT_LENGTH = 4;

export interface GeneratedInviteCode {
  code: string;
  codeHash: Buffer;
  codeHint: string;
}

/** Hashes a code the way it is stored; only the hash and a hint are kept. */
export function hashInviteCode(code: string): Buffer {
  return createHash('sha256').update(code).digest();
}

/** Makes a code of 128 random bits as base64url (22 characters) with its hash and hint. */
export function generateInviteCode(randomBytes: (size: number) => Uint8Array): GeneratedInviteCode {
  const code = Buffer.from(randomBytes(CODE_BYTES)).toString('base64url');
  return { code, codeHash: hashInviteCode(code), codeHint: code.slice(0, HINT_LENGTH) };
}
