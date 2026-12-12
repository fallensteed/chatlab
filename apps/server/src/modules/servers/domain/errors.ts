import type { ErrorCode } from '@chatlab/contracts';

/** An expected refusal of a servers use case; the HTTP layer maps `code` to a response. */
export class ServerRuleError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ServerRuleError';
  }
}
