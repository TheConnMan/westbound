import { defineConfig } from 'vite';

// Dev: proxy the API and sockets to a local `wrangler dev` of server/. The Worker checks the Origin header against
// PUBLIC_ORIGIN, so the proxy presents the Worker's own origin.
const port = process.env.WB_SERVER_PORT ?? '8787';
const target = `http://localhost:${port}`;
const proxy = { target, changeOrigin: true, headers: { origin: target } };

export default defineConfig({
  server: { port: Number(process.env.WB_CLIENT_PORT ?? 5173), strictPort: true, proxy: { '/api': proxy, '/ws': { ...proxy, ws: true } } },
  build: { outDir: 'dist', emptyOutDir: true },
});
