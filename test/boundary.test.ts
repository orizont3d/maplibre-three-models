// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '..', 'src');
const ALLOWED = [/^three$/, /^three\/examples\/jsm\//, /^maplibre-gl$/, /^\.\/[\w-]+\.js$/];

describe('package boundary', () => {
  it('src imports only its own files and the declared peers (three, maplibre-gl)', () => {
    const bad: string[] = [];
    for (const f of readdirSync(SRC).filter((n) => n.endsWith('.ts'))) {
      const text = readFileSync(join(SRC, f), 'utf8');
      for (const m of text.matchAll(/(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const spec = m[1] ?? m[2];
        if (!ALLOWED.some((r) => r.test(spec))) bad.push(`${f}: ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('src keeps no local paths or app storage', () => {
    for (const f of readdirSync(SRC)) {
      const text = readFileSync(join(SRC, f), 'utf8');
      expect(text).not.toMatch(/\/home\/|localStorage/);
    }
  });
});
