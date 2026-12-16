// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { drawLayer, setLayerCamera } from '../src/camera.js';

describe("a Three layer's camera", () => {
  it('writes the frame matrix in place (no garbage per frame): main matrix x origin', () => {
    const main = new Float64Array(16).map((_, i) => (i % 5 === 0 ? 2 : i / 10));
    const args = { defaultProjectionData: { mainMatrix: main } } as unknown as CustomRenderMethodInput;
    const origin = new THREE.Matrix4().makeTranslation(1, 2, 3);
    const cam = new THREE.Camera();
    const out = new THREE.Matrix4();
    const a = setLayerCamera(cam, args, origin, out), b = setLayerCamera(cam, args, origin, out);
    expect(a).toBe(b);
    expect(a.elements).toEqual(new THREE.Matrix4().fromArray(Array.from(main)).multiply(origin).elements);
    expect(cam.projectionMatrix.elements).toEqual(a.elements);
  });

  it('draws with a clean GL state: resetState before render', () => {
    const calls: string[] = [];
    const renderer = { resetState: () => calls.push('reset'), render: () => calls.push('render') } as unknown as THREE.WebGLRenderer;
    const args = { defaultProjectionData: { mainMatrix: new THREE.Matrix4().elements } } as unknown as CustomRenderMethodInput;
    drawLayer(renderer, new THREE.Scene(), new THREE.Camera(), args, new THREE.Matrix4());
    expect(calls).toEqual(['reset', 'render']);
  });
});
