import { defineConfig, mergeConfig } from 'vitest/config';
import { createVitestConfig } from '@chatlab/tooling/vitest';
import { TEST_WORKERS } from './test/support/workers';

export default mergeConfig(
  defineConfig(createVitestConfig()),
  defineConfig({
    test: {
      // Integration tests use one database per worker, created by the global setup.
      globalSetup: ['test/support/global-setup.ts'],
      maxWorkers: TEST_WORKERS,
    },
  }),
);
