import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { CONTENT_SECURITY_POLICY } from '@lexflow/shared/csp';

/**
 * Injects the strict production CSP into the built index.html. Vite dev uses a
 * relaxed CSP installed as a response header by the Electron main process.
 * Static web deployments get the same policy via public/_headers.
 */
function cspMetaPlugin(): Plugin {
  return {
    name: 'lexflow:csp-meta',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: CONTENT_SECURITY_POLICY,
          },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

export default defineConfig({
  // Relative asset paths are required when Electron loads index.html over file://.
  base: './',
  // Load the monorepo-root .env instead of apps/web/.env.
  envDir: '../../',
  plugins: [react(), tailwindcss(), cspMetaPlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
  },
});
