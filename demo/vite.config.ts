// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// MapLibre GL 6 loads its worker from a file next to the bundle that imports it
// (assets/maplibre-gl-worker.mjs). Vite does not emit that file, so the build copies it.
function maplibreWorker(): Plugin {
  return {
    name: 'maplibre-gl-worker',
    apply: 'build',
    generateBundle() {
      const file = fileURLToPath(
        new URL('../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url),
      );
      this.emitFile({ type: 'asset', fileName: 'assets/maplibre-gl-worker.mjs', source: readFileSync(file) });
    },
  };
}

export default defineConfig({
  root: import.meta.dirname,
  // GitHub Pages serves the demo under /<repo>/: the Pages workflow sets DEMO_BASE.
  base: process.env.DEMO_BASE ?? '/',
  publicDir: 'public',
  plugins: [maplibreWorker()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
