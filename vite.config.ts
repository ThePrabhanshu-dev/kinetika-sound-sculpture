import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base keeps GitHub Pages project sites, custom domains and local
// previews working from the same build. WASM assets are emitted by Vite.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1800,
    sourcemap: false,
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
});
