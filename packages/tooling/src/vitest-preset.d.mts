import type { ViteUserConfig } from 'vitest/config';

export const COVERAGE_THRESHOLD: number;
export function createVitestConfig(options?: {
  environment?: 'node' | 'jsdom';
  coverageExclude?: string[];
}): ViteUserConfig;
