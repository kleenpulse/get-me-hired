import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { pwa } from './pwa/vite-plugin.ts';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss(), pwa()],
  resolve: {
    // `@/` points at the repo root. There is no `src/` directory.
    alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
  },
  build: {
    outDir: 'dist',
    // The spike page is a separate, local-only entry and is never built.
    rollupOptions: { input: fileURLToPath(new URL('./index.html', import.meta.url)) },
  },
  server: { port: 5173, strictPort: true },
  test: {
    include: ['core/**/*.test.ts', 'app/**/*.test.ts'],
    environment: 'node',
    // In a cold run (a fresh copy and install), the workers all start at once and tests run several times slower: a
    // test that takes under 0.5 s alone has passed 5 s. 20 s keeps that from failing a test that passes, and still
    // stops a real hang. It never bounds the clock-bound tests, which assert their own limits.
    testTimeout: 20_000,
  },
});
