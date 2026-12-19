import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const scraperServerPort = Number(process.env.PORT ?? 4001);

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${scraperServerPort}`,
        changeOrigin: true,
      },
      '/ws': {
        target: `ws://127.0.0.1:${scraperServerPort}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
  },
});
