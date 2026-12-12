import { defineConfig } from 'drizzle-kit';

/** `drizzle-kit generate` writes forward-only SQL from the module schemas (docs/data-model.md#migrations). */
export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/modules/identity/adapters/schema.ts', './src/modules/audit/adapters/schema.ts'],
  out: './drizzle',
});
