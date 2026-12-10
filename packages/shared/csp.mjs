/**
 * Single source of truth for the production CSP.
 *
 * This file is plain ESM JavaScript on purpose: the Vite config is loaded by
 * Node before any bundling, and Node cannot import the TypeScript sources of
 * the workspace package. TypeScript consumers get types from csp.d.mts.
 *
 * Used by:
 *  - apps/desktop main process (dev header)
 *  - apps/web Vite build (meta tag injected into index.html)
 *  - apps/web/public/_headers for static web hosting
 *
 * Keep the Supabase wildcards in sync if you self-host or use a custom domain.
 */
const PROD_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "worker-src 'self' blob:",
];

export const CONTENT_SECURITY_POLICY = PROD_DIRECTIVES.join('; ');

/**
 * Vite's dev server injects an inline React Refresh preamble and talks to HMR
 * over a websocket, so development needs a slightly relaxed policy. This is
 * only installed by the Electron main process while `app.isPackaged === false`.
 */
export function buildDevCsp(origin) {
  const wsOrigin = origin.replace(/^http/, 'ws');
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' ${origin}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${origin} ${wsOrigin} https://*.supabase.co wss://*.supabase.co`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}
