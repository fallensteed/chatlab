import { returnToSchema } from '@chatlab/contracts';

/** Returns the path when it is a safe same-origin path, otherwise `/`. */
export function resolveReturnPath(value: unknown): string {
  return returnToSchema.parse(value);
}
