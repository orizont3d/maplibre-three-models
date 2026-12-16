// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Errors look the same in every tool: a TypeError for the wrong kind, a RangeError for a value not allowed, the package first.
import { describe, expect, it } from 'vitest';
import { ModelLayer } from '../src/index.js';

describe('errors', () => {
  it('a missing id is a TypeError that names the package', () => {
    expect(() => new ModelLayer({} as never)).toThrow(TypeError);
    expect(() => new ModelLayer({} as never)).toThrow(/^maplibre-three-models: /);
  });
});
