// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Fakes for the tests: a map with just what the layer uses, a Mercator view matrix like MapLibre's (looking down,
// north up), and a GLB made in memory (no file, nothing to license).
import * as THREE from 'three';
import { vi } from 'vitest';
import { LngLat, LngLatBounds, MercatorCoordinate, type CustomRenderMethodInput } from 'maplibre-gl';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

type Handler = (e?: unknown) => void;

export interface FakeMapOptions {
  center: [number, number];
  zoom?: number;
  width?: number;
  height?: number;
  /** The terrain: the ground at a point, or null while its DEM is not loaded. Without it, no terrain. */
  dem?: (lng: number, lat: number) => number | null;
}

export function fakeMap(o: FakeMapOptions) {
  const handlers = new Map<string, Set<Handler>>();
  const canvas = { clientWidth: o.width ?? 800, clientHeight: o.height ?? 600, style: { cursor: '' } };
  const state = { dem: o.dem };
  const map = {
    state,
    canvas,
    triggerRepaint: vi.fn(),
    getZoom: () => o.zoom ?? 15,
    getCenter: () => new LngLat(o.center[0], o.center[1]),
    getBounds: () => new LngLatBounds([o.center[0] - 0.05, o.center[1] - 0.05], [o.center[0] + 0.05, o.center[1] + 0.05]),
    getCanvas: () => canvas,
    getTerrain: () => (state.dem ? { source: 'dem' } : null),
    queryTerrainElevation: ([lng, lat]: [number, number]) => (state.dem ? (state.dem(lng, lat) ?? 0) : null),
    get terrain() {
      const dem = state.dem;
      return dem
        ? { getElevationAndDEMStateForLngLat: (ll: LngLat) => { const h = dem(ll.lng, ll.lat); return h === null ? { elevation: 0, demState: 'loading' } : { elevation: h, demState: 'loaded' }; } }
        : null;
    },
    on: (t: string, f: Handler) => { if (!handlers.has(t)) handlers.set(t, new Set()); handlers.get(t)!.add(f); },
    off: (t: string, f: Handler) => { handlers.get(t)?.delete(f); },
    fire: (t: string, e?: unknown) => { for (const f of [...(handlers.get(t) ?? [])]) f(e); },
    listenerCount: (t: string) => handlers.get(t)?.size ?? 0,
  };
  return map;
}
export type FakeMap = ReturnType<typeof fakeMap>;

/**
 * A main matrix like MapLibre's for Mercator: a camera `heightM` meters above `center`, looking straight down, north
 * up the screen. The Mercator world's y grows southward, so the view flips y first (as MapLibre's does).
 */
export function mercatorView(center: [number, number], heightM: number, width = 800, height = 600): { args: CustomRenderMethodInput; main: THREE.Matrix4 } {
  const c = MercatorCoordinate.fromLngLat(center, 0);
  const s = c.meterInMercatorCoordinateUnits();
  const cam = new THREE.PerspectiveCamera(40, width / height, heightM * s * 0.01, heightM * s * 10);
  cam.position.set(c.x, -c.y, heightM * s);
  cam.up.set(0, 1, 0);
  cam.lookAt(c.x, -c.y, 0);
  cam.updateMatrixWorld(true);
  const main = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
  const args = { defaultProjectionData: { mainMatrix: main.elements.slice(), projectionTransition: 0 } } as unknown as CustomRenderMethodInput;
  return { args, main };
}

/** Where a lng/lat at `altitude` meters falls on the screen of `main`, in CSS pixels. */
export function toScreen(main: THREE.Matrix4, lngLat: [number, number], altitude: number, width = 800, height = 600) {
  const m = MercatorCoordinate.fromLngLat(lngLat, 0);
  const p = new THREE.Vector3(m.x, m.y, altitude * m.meterInMercatorCoordinateUnits()).applyMatrix4(main);
  return { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
}

/** A renderer that draws nothing but updates the scene's matrices, as Three's does before drawing. */
export function fakeRenderer() {
  return {
    autoClear: false,
    resetState: vi.fn(),
    render: vi.fn((scene: THREE.Scene, camera: THREE.Camera) => { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }),
    dispose: vi.fn(),
  };
}

/** Node has no FileReader; GLTFExporter needs one to write binaries. */
function shimFileReader() {
  const g = globalThis as Record<string, unknown>;
  if (g.FileReader) return;
  g.FileReader = class {
    result: unknown = null;
    onloadend: (() => void) | null = null;
    readAsArrayBuffer(b: Blob) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
    readAsDataURL(b: Blob) {
      b.arrayBuffer().then((r) => { this.result = `data:${b.type || 'application/octet-stream'};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); });
    }
  };
}

/** A GLB with a 2 m cube named "box", whose "slide" animation moves it 0 -> 10 -> 0 m along x over 2 s. */
export async function animatedGlb(): Promise<ArrayBuffer> {
  shimFileReader();
  const scene = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2).translate(0, 1, 0), new THREE.MeshStandardMaterial({ color: '#888888' }));
  box.name = 'box';
  scene.add(box);
  const clip = new THREE.AnimationClip('slide', 2, [new THREE.VectorKeyframeTrack('box.position', [0, 1, 2], [0, 0, 0, 10, 0, 0, 0, 0, 0])]);
  return (await new GLTFExporter().parseAsync(scene, { binary: true, animations: [clip] })) as ArrayBuffer;
}
