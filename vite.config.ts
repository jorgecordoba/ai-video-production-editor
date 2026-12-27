import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { runwayDevProxy } from './scripts/vite-runway-dev-proxy.mjs';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), runwayDevProxy()],
  base: './', // Crucial for Electron to load assets from the file system
  define: {
    'process.env': {} // Polyfill process.env to prevent crashes in renderer
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false, // Disable source maps for production
  },
});
