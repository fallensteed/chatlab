export interface AppAdminConfig {
  subjects: readonly string[];
  claim?: string;
  value?: string;
}

function claimGrantsAdmin(config: AppAdminConfig, claims: Record<string, unknown>): boolean {
  if (config.claim === undefined || config.value === undefined) return false;
  const claim = claims[config.claim];
  return Array.isArray(claim) ? claim.includes(config.value) : claim === config.value;
}

/** True when the subject is listed or the configured claim holds the configured value. */
export function isAppAdmin(
  config: AppAdminConfig,
  subject: string,
  claims: Record<string, unknown>,
): boolean {
  return config.subjects.includes(subject) || claimGrantsAdmin(config, claims);
}
