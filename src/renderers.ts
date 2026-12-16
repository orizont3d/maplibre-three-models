// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The renderer a layer draws with: on MapLibre's own canvas and context (custom layers draw into the map's frame,
// so nothing clears it). Every layer draws into the same context anyway; they share one renderer per GL context
// (a WeakMap keyed by the context, so it goes with the map), and each resets its state before drawing.
import * as THREE from 'three';
import type { Map as MLMap } from 'maplibre-gl';

const shared = new WeakMap<object, THREE.WebGLRenderer>();
const sharedSet = new WeakSet<THREE.WebGLRenderer>();

/** A renderer that shares the map's canvas and GL context; MapLibre clears the frame, the layer only adds to it.
 *  Shared by every layer of the map. A layer that needs a renderer-wide setting (tone mapping, sorting, clipping)
 *  sets it only around its own draw, with `withSettings`. */
export function mapRenderer(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext, antialias = true): THREE.WebGLRenderer {
  let r = shared.get(gl);
  if (!r) {
    r = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias });
    r.autoClear = false;
    shared.set(gl, r);
    sharedSet.add(r);
  }
  return r;
}

/** The renderer-wide settings a layer may change for its own draw on the shared renderer. */
export type RendererSettings = Partial<Pick<THREE.WebGLRenderer, 'toneMapping' | 'toneMappingExposure' | 'outputColorSpace' | 'sortObjects' | 'localClippingEnabled'>>;

/** Draws with `settings` on the shared renderer and puts the previous values back after (also when the draw throws),
 *  so the next layer on the map's renderer sees the defaults it expects. */
export function withSettings<T>(renderer: THREE.WebGLRenderer, settings: RendererSettings, draw: () => T): T {
  const r = renderer as unknown as Record<string, unknown>;
  const keys = Object.keys(settings) as (keyof RendererSettings)[];
  const prev = keys.map((k) => r[k]);
  for (const k of keys) r[k] = settings[k];
  try { return draw(); } finally { keys.forEach((k, i) => { r[k] = prev[i]; }); }
}

/** A map renderer let go when its layer is removed. A renderer of the layer's own is disposed; the shared one stays
 *  for the map's other layers. The context stays (it is the map's). */
export function releaseMapRenderer(renderer: THREE.WebGLRenderer | undefined) {
  if (!renderer || sharedSet.has(renderer)) return;
  renderer.dispose();
}

/** Frees what a scene holds on the GPU: every mesh's geometry and material(s), and with `maps` their textures too. */
export function disposeScene(scene: THREE.Object3D, maps = false) {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mat = mesh.material as (THREE.Material & Record<string, unknown>) | (THREE.Material & Record<string, unknown>)[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      if (maps) for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
      m.dispose();
    }
  });
}
