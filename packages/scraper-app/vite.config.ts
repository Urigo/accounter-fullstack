import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';

const scraperServerPort = Number(process.env.PORT ?? 4001);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // The web client's own alias: its components are compiled from source into this app.
    alias: { '@': resolve(import.meta.dirname, '../client/src') },
    dedupe: ['react', 'react-dom'],
  },
  server: {
    proxy: {
      '/api': {
        target: `http://localhost:${scraperServerPort}`,
        changeOrigin: true,
      },
      '/ws': {
        target: `ws://localhost:${scraperServerPort}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
  },
});
