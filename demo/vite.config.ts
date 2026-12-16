// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  // GitHub Pages serves the demo under /<repo>/: the Pages workflow sets DEMO_BASE.
  base: process.env.DEMO_BASE ?? '/',
  publicDir: 'public',
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
