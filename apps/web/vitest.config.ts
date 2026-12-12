import { defineConfig } from 'vitest/config';
import { createVitestConfig } from '@chatlab/tooling/vitest';

export default defineConfig(createVitestConfig({ environment: 'jsdom' }));
