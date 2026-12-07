import { defineConfig } from 'vite';

// base relative : fonctionne sur GitHub Pages, un sous-dossier ou un hébergement statique quelconque
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
});
