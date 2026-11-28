// Vite builds the board demo (board.html). The look mock under mock/ is served as plain files and not bundled.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  base: './',
  resolve: { alias: [{ find: /^papercraft\//, replacement: `${here('./vendor/papercraft/')}` }] },
  build: { outDir: 'dist', target: 'es2022', chunkSizeWarningLimit: 2000, rollupOptions: { input: { board: here('./board.html') } } },
  server: { port: 5173, host: true },
  preview: { port: 4173 },
});
