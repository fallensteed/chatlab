export interface Profile {
  displayName: string;
  email: string | null;
}

/** Longest stored display name. */
export const MAX_DISPLAY_NAME_LENGTH = 80;
const FALLBACK_DISPLAY_NAME = 'User';
const DISPLAY_NAME_CLAIMS = ['name', 'preferred_username', 'email'] as const;

function nonBlankText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** Display name and email taken from ID token claims. */
export function profileFromClaims(claims: Record<string, unknown>): Profile {
  const names = DISPLAY_NAME_CLAIMS.map((claim) => nonBlankText(claims[claim]));
  const displayName = names.find((name) => name !== null) ?? FALLBACK_DISPLAY_NAME;
  return {
    displayName: displayName.slice(0, MAX_DISPLAY_NAME_LENGTH),
    email: nonBlankText(claims.email),
  };
}
