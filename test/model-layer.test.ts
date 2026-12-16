// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Map as MLMap, MapMouseEvent } from 'maplibre-gl';
import { animatedGlb, fakeMap, fakeRenderer, mercatorView, toScreen, type FakeMap } from './helpers.js';

const renderer = fakeRenderer();
vi.mock('../src/renderers.js', async (orig) => ({
  ...(await orig<typeof import('../src/renderers.js')>()),
  mapRenderer: () => renderer,
}));
const { ModelLayer } = await import('../src/model-layer.js');
const { ManualClock } = await import('../src/clock.js');

const CENTER: [number, number] = [11.39, 47.27];
const gl = {} as WebGL2RenderingContext;

/** A box `size` meters wide and tall, standing on its base (Y-up). */
function box(size = 10) {
  return new THREE.Mesh(new THREE.BoxGeometry(size, size, size).translate(0, size / 2, 0), new THREE.MeshBasicMaterial());
}

function mount(layer: InstanceType<typeof ModelLayer>, map: FakeMap) {
  layer.onAdd(map as unknown as MLMap, gl);
}

function frame(layer: InstanceType<typeof ModelLayer>, heightM = 300) {
  const v = mercatorView(CENTER, heightM);
  layer.render(gl, v.args);
  return v;
}

beforeEach(() => { renderer.render.mockClear(); });
afterEach(() => { vi.unstubAllGlobals(); });

/** A stand in for the browser's `prefers-reduced-motion: reduce`; `set` changes it and tells the listeners. */
function systemMotion(reduce: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    matches: reduce,
    addEventListener: (_: string, l: () => void) => { listeners.add(l); },
    removeEventListener: (_: string, l: () => void) => { listeners.delete(l); },
  };
  vi.stubGlobal('window', { matchMedia: () => mq });
  return { listeners, set(on: boolean) { mq.matches = on; for (const l of [...listeners]) l(); } };
}

describe('adding models', () => {
  it('checks its input and refuses a duplicate id', async () => {
    const layer = new ModelLayer({ id: 'm' });
    await expect(layer.add({ id: 'a', lngLat: CENTER } as never)).rejects.toThrow(/exactly one of url or object/);
    await expect(layer.add({ id: 'a', object: box(), lngLat: [NaN, 1] })).rejects.toThrow(/lngLat/);
    await expect(layer.add({ id: 'a', object: box(), lngLat: CENTER, scale: 0 })).rejects.toThrow(/scale/);
    await layer.add({ id: 'a', object: box(), lngLat: CENTER });
    await expect(layer.add({ id: 'a', object: box(), lngLat: CENTER })).rejects.toThrow(/already/);
    expect(layer.models().map((m) => m.id)).toEqual(['a']);
  });

  it('updates and removes; a removed object is not disposed (it stays the caller\'s)', async () => {
    const layer = new ModelLayer({ id: 'm' });
    const obj = box();
    const dispose = vi.spyOn(obj.geometry, 'dispose');
    await layer.add({ id: 'a', object: obj, lngLat: CENTER });
    expect(layer.update('a', { heading: 90, name: 'House' })?.name).toBe('House');
    expect(layer.update('nope', {})).toBeNull();
    expect(() => layer.update('a', { scale: -1 })).toThrow(/scale/);
    expect(layer.remove('a')).toBe(true);
    expect(layer.remove('a')).toBe(false);
    expect(dispose).not.toHaveBeenCalled();
  });
});

describe('on the terrain', () => {
  it('hidden while the DEM is not in (null), seated once the tile comes, seated again when the terrain changes', async () => {
    let h: number | null = null;
    const map = fakeMap({ center: CENTER, dem: () => h });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    const handle = await layer.add({ id: 'a', object: box(), lngLat: CENTER, altitude: 2 });
    expect(handle.ground).toBeNull();
    frame(layer);
    expect(layer.get('a')!.ground).toBeNull();
    expect(handle.object.parent!.visible).toBe(false);
    expect(layer.groundsReady()).toBe(false);

    h = 600;
    map.fire('sourcedata', { sourceId: 'dem', tile: {} });
    frame(layer);
    expect(layer.get('a')!.ground).toBe(600);
    expect(handle.object.parent!.visible).toBe(true);
    expect(layer.groundsReady()).toBe(true);

    // A known ground is not read again until the terrain says something changed.
    h = 650;
    frame(layer);
    expect(layer.get('a')!.ground).toBe(600);
    map.fire('terrain');
    frame(layer);
    expect(layer.get('a')!.ground).toBe(650);
  });

  it('without terrain the ground is sea level (0) and the model shows', async () => {
    const map = fakeMap({ center: CENTER });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    const handle = await layer.add({ id: 'a', object: box(), lngLat: CENTER });
    frame(layer);
    expect(layer.get('a')!.ground).toBe(0);
    expect(handle.object.parent!.visible).toBe(true);
  });

  it('draws nothing outside its zoom range, nor on the globe when told not to', async () => {
    const map = fakeMap({ center: CENTER, zoom: 8 });
    const layer = new ModelLayer({ id: 'm', minZoom: 10, globe: false });
    mount(layer, map);
    await layer.add({ id: 'a', object: box(), lngLat: CENTER });
    frame(layer);
    expect(renderer.render).not.toHaveBeenCalled();
    const map2 = fakeMap({ center: CENTER });
    const layer2 = new ModelLayer({ id: 'n', globe: false });
    mount(layer2, map2);
    await layer2.add({ id: 'a', object: box(), lngLat: CENTER });
    const v = mercatorView(CENTER, 300);
    (v.args.defaultProjectionData as { projectionTransition: number }).projectionTransition = 1;
    layer2.render(gl, v.args);
    expect(renderer.render).not.toHaveBeenCalled();
  });
});

describe('picking (raycast with the frame matrix inverse)', () => {
  it('finds a cube under its screen point, with lng/lat and altitude of the hit; nothing beside it', async () => {
    const map = fakeMap({ center: CENTER });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    await layer.add({ id: 'cube', name: 'Cube', object: box(10), lngLat: CENTER });
    expect(layer.queryAt({ x: 400, y: 300 })).toEqual([]); // no frame drawn yet
    frame(layer);
    const hits = layer.queryAt({ x: 400, y: 300 });
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe('cube');
    expect(hits[0].name).toBe('Cube');
    expect(hits[0].altitude).toBeCloseTo(10, 1);
    expect(hits[0].lngLat[0]).toBeCloseTo(CENTER[0], 6);
    expect(hits[0].lngLat[1]).toBeCloseTo(CENTER[1], 6);
    expect(layer.queryAt({ x: 10, y: 10 })).toEqual([]);
  });

  it('a model far from the view center is hit where it is drawn (its own origin)', async () => {
    const map = fakeMap({ center: CENTER });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    const far: [number, number] = [CENTER[0] + 0.0012, CENTER[1] + 0.0006];
    await layer.add({ id: 'far', object: box(4), lngLat: far, heading: 33 });
    const v = frame(layer);
    const p = toScreen(v.main, far, 4);
    const hits = layer.queryAt(p);
    expect(hits.map((h) => h.id)).toEqual(['far']);
    expect(hits[0].lngLat[0]).toBeCloseTo(far[0], 5);
    expect(hits[0].lngLat[1]).toBeCloseTo(far[1], 5);
  });

  it('nearest first; hidden models are not hit', async () => {
    const map = fakeMap({ center: CENTER });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    await layer.add({ id: 'low', object: box(10), lngLat: CENTER });
    await layer.add({ id: 'high', object: box(10), lngLat: CENTER, altitude: 50 });
    frame(layer);
    expect(layer.queryAt({ x: 400, y: 300 }).map((h) => h.id)).toEqual(['high', 'low']);
    layer.get('high')!.object.visible = false;
    expect(layer.queryAt({ x: 400, y: 300 }).map((h) => h.id)).toEqual(['low']);
  });

  it('instances: hit with their instance id', async () => {
    const map = fakeMap({ center: CENTER });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    const geometry = new THREE.BoxGeometry(6, 6, 6).translate(0, 3, 0);
    const spot: [number, number] = [CENTER[0] + 0.001, CENTER[1]];
    const handle = await layer.addInstances({ id: 'trees', geometry, material: new THREE.MeshBasicMaterial(), positions: [[CENTER[0] - 0.001, CENTER[1]], spot, CENTER], scale: [1, 1, 1] });
    expect(handle.count).toBe(3);
    const v = frame(layer);
    const hits = layer.queryAt(toScreen(v.main, spot, 6));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ id: 'trees', kind: 'instances', instanceId: 1 });
    expect(layer.queryAt({ x: 400, y: 300 })[0].instanceId).toBe(2);
  });

  it('instances wait for their own ground, one by one', async () => {
    const map = fakeMap({ center: CENTER, dem: (lng) => (lng > CENTER[0] ? 100 : null) });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    const east: [number, number] = [CENTER[0] + 0.001, CENTER[1]];
    const west: [number, number] = [CENTER[0] - 0.001, CENTER[1]];
    await layer.addInstances({ id: 't', geometry: new THREE.BoxGeometry(6, 6, 6).translate(0, 3, 0), material: new THREE.MeshBasicMaterial(), positions: [west, east] });
    const v = frame(layer);
    expect(layer.queryAt(toScreen(v.main, west, 6))).toEqual([]);
    expect(layer.queryAt(toScreen(v.main, east, 106))[0]?.instanceId).toBe(1);
    expect(layer.groundsReady()).toBe(false);
  });
});

describe('events', () => {
  it('click, mouseenter, mouseleave on a model, with a pointer cursor while over it', async () => {
    const map = fakeMap({ center: CENTER });
    const layer = new ModelLayer({ id: 'm' });
    mount(layer, map);
    await layer.add({ id: 'cube', name: 'Cube', object: box(10), lngLat: CENTER });
    frame(layer);
    const seen: string[] = [];
    layer.on('click', (e) => seen.push(`click ${e.name}`));
    layer.on('mouseenter', (e) => seen.push(`enter ${e.id}`));
    layer.on('mouseleave', (e) => seen.push(`leave ${e.id}`));
    const ev = (x: number, y: number) => ({ point: { x, y } }) as unknown as MapMouseEvent;
    map.fire('mousemove', ev(400, 300));
    expect(map.canvas.style.cursor).toBe('pointer');
    map.fire('mousemove', ev(401, 300));
    map.fire('click', ev(400, 300));
    map.fire('click', ev(5, 5));
    map.fire('mousemove', ev(5, 5));
    expect(map.canvas.style.cursor).toBe('');
    expect(seen).toEqual(['enter cube', 'click Cube', 'leave cube']);
    layer.onRemove();
    expect(map.listenerCount('click')).toBe(0);
    expect(map.listenerCount('mousemove')).toBe(0);
  });
});

describe('glTF animations on an injected clock', () => {
  async function animatedLayer(reducedMotion: boolean, clock = new ManualClock()) {
    const glb = await animatedGlb();
    let loads = 0;
    const loader = { loadAsync: async () => { loads++; return new GLTFLoader().parseAsync(glb.slice(0), ''); } };
    const layer = new ModelLayer({ id: 'm', clock, loader, reducedMotion });
    const map = fakeMap({ center: CENTER });
    mount(layer, map);
    const handle = await layer.add({ id: 'a', url: 'mem://slide.glb', lngLat: CENTER, animation: 'slide' });
    return { layer, handle, clock, map, loads: () => loads };
  }
  const boxX = (o: THREE.Object3D) => o.getObjectByName('box')!.position.x;

  it('a frame is a pure function of the clock: same time, same pose, whatever came before', async () => {
    const { layer, handle, clock } = await animatedLayer(false);
    expect(handle.animations).toEqual(['slide']);
    clock.set(0.5); frame(layer);
    const a = boxX(handle.object);
    expect(a).toBeCloseTo(5, 5);
    clock.set(1.7); frame(layer);
    clock.set(2.5); frame(layer); // looped: 0.5 into the clip
    expect(boxX(handle.object)).toBeCloseTo(a, 9);
    clock.set(0.5); frame(layer);
    expect(boxX(handle.object)).toBe(a);

    const other = await animatedLayer(false);
    other.clock.set(0.5); frame(other.layer);
    expect(boxX(other.handle.object)).toBe(a);
  });

  it('with reduced motion the animation rests on its first frame and asks for no repaint', async () => {
    const { layer, handle, clock, map } = await animatedLayer(true);
    clock.set(0.5);
    map.triggerRepaint.mockClear();
    frame(layer);
    expect(boxX(handle.object)).toBe(0);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
    layer.setReducedMotion(false);
    map.triggerRepaint.mockClear();
    frame(layer);
    expect(boxX(handle.object)).toBeCloseTo(5, 5);
    expect(map.triggerRepaint).toHaveBeenCalled();
    layer.setReducedMotion(true);
    expect(layer.reducedMotion).toBe(true);
  });

  it('keeps an override of reduced motion when the layer is removed and added again', () => {
    const system = systemMotion(false);
    const layer = new ModelLayer({ id: 'm' });
    const map = fakeMap({ center: CENTER });
    mount(layer, map);
    layer.setReducedMotion(true);
    layer.onRemove();
    mount(layer, map);
    expect(system.listeners.size).toBe(0);
    system.set(true);
    system.set(false);
    expect(layer.reducedMotion).toBe(true);
    layer.setReducedMotion(false);
    layer.onRemove();
    system.set(true);
    mount(layer, map);
    expect(layer.reducedMotion).toBe(false);
    layer.onRemove();
  });

  it("with 'auto' a layer added again follows the system setting as it is then, with one listener", () => {
    const system = systemMotion(false);
    const layer = new ModelLayer({ id: 'm' });
    const map = fakeMap({ center: CENTER });
    mount(layer, map);
    expect(system.listeners.size).toBe(1);
    layer.onRemove();
    expect(system.listeners.size).toBe(0);
    system.set(true);
    mount(layer, map);
    expect(system.listeners.size).toBe(1);
    expect(layer.reducedMotion).toBe(true);
    system.set(false);
    expect(layer.reducedMotion).toBe(false);
    layer.onRemove();
  });

  it('loads a url once for many models; an unknown animation name is an error, not a silent still', async () => {
    const { layer, loads } = await animatedLayer(false);
    await layer.add({ id: 'b', url: 'mem://slide.glb', lngLat: CENTER });
    expect(loads()).toBe(1);
    await expect(layer.add({ id: 'c', url: 'mem://slide.glb', lngLat: CENTER, animation: 'walk' })).rejects.toThrow(/no animation "walk".*"slide"/);
    expect(layer.models().map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('an update with an unknown animation changes nothing: no move, no rename, the old animation still plays', async () => {
    const { layer, handle, clock } = await animatedLayer(false);
    const far: [number, number] = [CENTER[0] + 0.01, CENTER[1]];
    expect(() => layer.update('a', { lngLat: far, name: 'Moved', altitude: 30, animation: 'walk' })).toThrow(/no animation "walk"/);
    const after = layer.get('a')!;
    expect(after.lngLat).toEqual(CENTER);
    expect(after.name).toBe(handle.name);
    clock.set(0.5); frame(layer);
    expect(boxX(handle.object)).toBeCloseTo(5, 5);
  });

  it('instances from a glTF file', async () => {
    const { layer } = await animatedLayer(false);
    const h = await layer.addInstances({ id: 'many', url: 'mem://slide.glb', positions: [CENTER, [CENTER[0] + 0.001, CENTER[1]]] });
    expect(h.count).toBe(2);
    expect((h.object.children[0] as THREE.InstancedMesh).count).toBe(2);
  });
});
