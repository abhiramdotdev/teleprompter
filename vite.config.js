import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import manifest from './src/manifest.json';

export default defineConfig({
  plugins: [
    tailwindcss(),
    crx({ manifest })
  ],
  build: {
    rollupOptions: {
      input: {
        offscreen: 'src/offscreen.html'
      },
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules')) return 'vendor';
        }
      }
    }
  },
  server: {
    port: 5176,
    strictPort: true,
    hmr: true,
    cors: {
      origin: '*',
      credentials: false
    },
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,OPTIONS',
      'Access-Control-Allow-Headers': '*'
    }
  }
});
