import { defineConfig } from 'drizzle-kit';

/** `drizzle-kit generate` writes forward-only SQL from the module schemas (docs/data-model.md#migrations). */
export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './src/modules/identity/adapters/schema.ts',
    './src/modules/audit/adapters/schema.ts',
    './src/modules/servers/adapters/schema.ts',
    './src/modules/channels/adapters/schema.ts',
    './src/modules/messaging/adapters/schema.ts',
    './src/modules/files/adapters/schema.ts',
    './src/modules/admin/adapters/schema.ts',
  ],
  out: './drizzle',
});
