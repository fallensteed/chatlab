import { defineConfig } from 'vite';

const DEV_HOST = '127.0.0.1';
const DEV_PORT = 15173;
const SERVER_ORIGIN = 'http://127.0.0.1:13000';

export default defineConfig({
  server: {
    host: DEV_HOST,
    port: DEV_PORT,
    strictPort: true,
    proxy: { '/api': SERVER_ORIGIN },
  },
});
