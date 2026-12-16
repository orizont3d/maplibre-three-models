// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// One renderer per GL context, shared by the map's layers; freeing a scene. No WebGL: the renderer is a stand in.
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

vi.mock('three', async (orig) => {
  const real = await orig<typeof import('three')>();
  class FakeRenderer { autoClear = true; dispose = vi.fn(); constructor(readonly params: unknown) {} }
  return { ...real, WebGLRenderer: FakeRenderer };
});
const { disposeScene, mapRenderer, releaseMapRenderer } = await import('../src/index.js');

const map = { getCanvas: () => ({}) } as never;

describe('mapRenderer and releaseMapRenderer', () => {
  it('one renderer per context, on the map canvas, that never clears the map frame', () => {
    const gl = {} as WebGL2RenderingContext;
    const a = mapRenderer(map, gl), b = mapRenderer(map, gl);
    expect(a).toBe(b);
    expect(a.autoClear).toBe(false);
    expect(mapRenderer(map, {} as WebGL2RenderingContext)).not.toBe(a);
  });
  it('the shared renderer stays when a layer lets it go; a renderer of its own is disposed; none is fine', () => {
    const shared = mapRenderer(map, {} as WebGL2RenderingContext);
    releaseMapRenderer(shared);
    expect(shared.dispose).not.toHaveBeenCalled();
    const own = new THREE.WebGLRenderer();
    releaseMapRenderer(own);
    expect(own.dispose).toHaveBeenCalledTimes(1);
    expect(() => releaseMapRenderer(undefined)).not.toThrow();
  });
});

describe('disposeScene', () => {
  const build = () => {
    const tex = new THREE.Texture();
    const one = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: tex }));
    const many = new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
    const group = new THREE.Group();
    group.add(one, new THREE.Group().add(many), new THREE.Object3D());
    const seen: string[] = [];
    const watch = (o: THREE.EventDispatcher<{ dispose: object }>, name: string) => o.addEventListener('dispose', () => seen.push(name));
    watch(one.geometry, 'g1'); watch(one.material, 'm1'); watch(tex, 'tex');
    watch(many.geometry, 'g2'); (many.material as THREE.Material[]).forEach((m, i) => watch(m, `m2.${i}`));
    return { group, seen };
  };
  it('frees every geometry and material, nested and in arrays, and leaves the textures by default', () => {
    const { group, seen } = build();
    disposeScene(group);
    expect(seen.sort()).toEqual(['g1', 'g2', 'm1', 'm2.0', 'm2.1']);
  });
  it('with maps, the textures too', () => {
    const { group, seen } = build();
    disposeScene(group, true);
    expect(seen).toContain('tex');
  });
});
