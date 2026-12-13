import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { dedupe: ['react', 'react-dom', 'react-router', '@tanstack/react-query'] },
  server: {
    port: 4112,
    proxy: { '/api': process.env.MASTRA_API_URL ?? 'http://localhost:4111' },
  },
});
