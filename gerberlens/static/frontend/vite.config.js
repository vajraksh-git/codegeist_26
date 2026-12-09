import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { defineConfig } from 'vite';

const require = createRequire(import.meta.url);
const tracespaceEntries = [
  ['gerber-parser', 'gerberParser'],
  ['gerber-plotter', 'gerberPlotter'],
];

// tracespace dist bundles are webpack global scripts (`var gerberParser = ...`), not CJS/UMD modules.
// Expose their global factory as an ESM default export so Vite/Rollup never wraps them as `{}`.
function tracespaceBrowserBundles() {
  const byVirtualId = new Map(
    tracespaceEntries.map(([name, symbol]) => [
      '\0' + name,
      { file: require.resolve(name + '/dist/' + name + '.min.js'), symbol },
    ]),
  );
  const byName = new Map(tracespaceEntries.map(([name]) => [name, '\0' + name]));

  return {
    name: 'tracespace-browser-bundles',
    enforce: 'pre',
    resolveId(source) {
      return byName.get(source) || null;
    },
    load(id) {
      const entry = byVirtualId.get(id);
      if (!entry) return null;
      // Webpack 3's global shim evaluates a Function in strict ESM. Forge only needs the browser global.
      const source = readFileSync(entry.file, 'utf8').replaceAll(
        'new Function("return this")()',
        'globalThis',
      );
      return `${source}\nexport default ${entry.symbol};\n`;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [tracespaceBrowserBundles()],
  optimizeDeps: {
    exclude: ['gerber-parser', 'gerber-plotter'],
  },
  build: {
    sourcemap: false,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
});
