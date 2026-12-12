import { defineConfig } from 'vitest/config';
import { createVitestConfig } from './src/vitest-preset.mjs';

export default defineConfig(
  // The .d.mts file only declares types for the preset, it has no runtime code.
  createVitestConfig({ coverageExclude: ['src/**/*.d.mts'] }),
);
