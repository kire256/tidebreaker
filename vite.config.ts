import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build` -> dist/ (normal multi-file build)
// `npm run build:single` -> dist-single/index.html (one self-contained file)
// `npm run build:test` -> dist-test/index.html (the same, with the Debug panel)
// `npm run android:sync` also runs the android-test mode: the web files of the debug APK, which has the Debug panel too
const OUT: Record<string, string> = { single: 'dist-single', test: 'dist-test', 'android-test': 'android/app/src/debug/assets/public' };

// The Debug panel can unlock the full game, so a public build that still contains it must fail.
const noDebugPanel = (): Plugin => ({
  name: 'no-debug-panel',
  generateBundle(_, bundle) {
    for (const f of Object.values(bundle)) if (f.type === 'chunk' && f.code.includes('Cycle: auto / free / full')) this.error(`the Debug panel is in a public build (${f.fileName})`);
  },
});

export default defineConfig(({ mode, command }) => {
  const test = command === 'serve' || mode === 'test' || mode === 'android-test';
  return {
    base: './',
    assetsInclude: ['**/*.glb'],
    define: { __TEST_BUILD__: JSON.stringify(test) },
    plugins: [...(test ? [] : [noDebugPanel()]), ...(mode === 'single' || mode === 'test' ? [viteSingleFile()] : [])],
    build: {
      outDir: OUT[mode] ?? 'dist',
      chunkSizeWarningLimit: 2000,
    },
  };
});
