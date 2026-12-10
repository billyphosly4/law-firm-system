// The CSP implementation lives in a plain-JS module so the Vite config can load
// it without transpiling workspace TypeScript. See csp.d.mts for the types.
export { CONTENT_SECURITY_POLICY, buildDevCsp } from '../csp.mjs';
