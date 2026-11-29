import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
import { flagLensVitePlugin } from '../../packages/flaglens-devtools/src/vitePlugin';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    flagLensVitePlugin({
      target: process.env.FLAGSMITH_API_URL || 'http://localhost:8000',
      managementApiKey: process.env.FLAGSMITH_MANAGEMENT_API_KEY || '',
    }),
  ],
  resolve: {
    alias: {
      '@flaglens/devtools': path.resolve(__dirname, '../../packages/flaglens-devtools/src/index.ts'),
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
});
