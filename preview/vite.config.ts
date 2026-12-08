// Dev-only preview of the Add flow against the test fixtures, without signing in:
//   npx vite --config preview/vite.config.ts   then open http://localhost:5175/preview/add.html?fid=900016
// Not part of `npm run build`. Both manifests are swapped for fixture ones, and /catalog/ serves
// src/lib/__fixtures__ (the table after a short delay, so the loading state shows).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = fileURLToPath(new URL('../src/lib/__fixtures__/', import.meta.url));
const manifests = fileURLToPath(new URL('../src/preview/manifests.ts', import.meta.url));

export default defineConfig({
  root,
  plugins: [
    react(),
    {
      name: 'fixture-catalog',
      configureServer(server) {
        server.middlewares.use('/catalog/', (req, res) => {
          const file = (req.url ?? '').replace(/^\//, '').replace(/[?#].*$/, '');
          if (!/^[\w-]+-fixture\.json$/.test(file)) {
            res.statusCode = 404;
            res.end();
            return;
          }
          const delay = file.startsWith('table-') ? 900 : 150;
          setTimeout(() => {
            res.setHeader('content-type', 'application/json');
            res.end(readFileSync(fixtures + file));
          }, delay);
        });
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^\.\/catalog-manifest$/, replacement: manifests },
      { find: /^\.\/profiles-manifest$/, replacement: manifests },
    ],
  },
  server: { port: 5175, strictPort: true },
});
