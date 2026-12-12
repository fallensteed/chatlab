import { describe, expect, it } from 'vitest';
import { profileFromClaims } from '../../../../src/modules/identity/domain/profile';

describe('profileFromClaims', () => {
  it.each([
    ['name first', { name: 'Ada', preferred_username: 'ada', email: 'a@x.io' }, 'Ada'],
    ['preferred_username next', { preferred_username: 'ada', email: 'a@x.io' }, 'ada'],
    ['email next', { email: 'a@x.io' }, 'a@x.io'],
    ['User last', {}, 'User'],
    ['blank name skipped', { name: '   ', preferred_username: 'ada' }, 'ada'],
    ['non-string name skipped', { name: 5, preferred_username: 'ada' }, 'ada'],
    ['trimmed', { name: '  Ada  ' }, 'Ada'],
  ])('%s', (_name, claims, displayName) => {
    expect(profileFromClaims(claims).displayName).toBe(displayName);
  });

  it('cuts the display name to 80 characters', () => {
    expect(profileFromClaims({ name: 'a'.repeat(100) }).displayName).toBe('a'.repeat(80));
  });

  it('keeps the email, or null when absent', () => {
    expect(profileFromClaims({ email: 'a@x.io' }).email).toBe('a@x.io');
    expect(profileFromClaims({}).email).toBeNull();
  });
});
