import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    main: 'src/main/index.ts',
    preload: 'src/preload/index.ts',
  },
  outDir: 'dist',
  format: ['cjs'],
  outExtension: () => ({ js: '.cjs' }),
  platform: 'node',
  target: 'node22',
  bundle: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  // Electron and updater stay external; electron-builder ships them.
  external: ['electron', 'electron-updater'],
  // Workspace source is bundled into each entry so no runtime resolution needed.
  noExternal: ['@lexflow/shared'],
});
