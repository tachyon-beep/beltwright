import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    target: 'es2022',
    // Three.js makes the single POC bundle ~650 kB minified (~165 kB gzip);
    // still inside the policy budget, so raise the generic 500 kB warning.
    chunkSizeWarningLimit: 800,
  },
});
