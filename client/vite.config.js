// Builds the game client (index.html) and the board demo (board.html). The look mock under mock/ is served as plain
// files and not bundled. Dev proxies the API and sockets to a local `wrangler dev` of server/; the Worker checks the
// Origin header against PUBLIC_ORIGIN, so the proxy presents the Worker's own origin.
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const port = process.env.WB_SERVER_PORT ?? '8787';
const target = `http://localhost:${port}`;
const proxy = { target, changeOrigin: true, headers: { origin: target } };

export default defineConfig({
  // Absolute base: the app uses History API routes such as /games/:id, so assets must not resolve relative to them.
  base: '/',
  resolve: { alias: [{ find: /^papercraft\//, replacement: `${here('./vendor/papercraft/')}` }] },
  build: {
    outDir: 'dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { index: here('./index.html'), board: here('./board.html') } },
  },
  server: {
    port: Number(process.env.WB_CLIENT_PORT ?? 5173), strictPort: true, host: true,
    proxy: { '/api': proxy, '/ws': { ...proxy, ws: true } },
  },
  preview: { port: 4173 },
});
