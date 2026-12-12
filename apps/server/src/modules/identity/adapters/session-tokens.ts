import { createHash, randomBytes } from 'node:crypto';
import type { SessionTokens } from '../domain/ports';

const TOKEN_BYTES = 32; // 256 bits

/** Random base64url tokens; only their SHA-256 digest is ever stored. */
export const sessionTokens: SessionTokens = {
  generate: () => randomBytes(TOKEN_BYTES).toString('base64url'),
  hash: (token) => createHash('sha256').update(token).digest(),
};
