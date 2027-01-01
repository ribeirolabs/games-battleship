import { defineConfig } from 'vite';

export default defineConfig({
  // In development the rooms come from `pnpm run server`.
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
});
