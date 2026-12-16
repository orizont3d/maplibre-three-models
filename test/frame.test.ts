// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MercatorCoordinate } from 'maplibre-gl';
import { EARTH_RADIUS_M, globeFrame, globeWorldToLngLat, localFrame, localToLngLat, mercatorWorldToLngLat, poseMatrix } from '../src/frame.js';

const RAD = Math.PI / 180;
/** Great-circle distance in meters on MapLibre's sphere. */
function haversine(a: [number, number], b: [number, number]): number {
  const dLat = (b[1] - a[1]) * RAD, dLng = (b[0] - a[0]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

describe('the local frame (meters <-> lng/lat)', () => {
  const center: [number, number] = [11.39, 47.27];

  it('local meters are true meters at the center (east and north)', () => {
    const toLocal = localFrame(center);
    const east: [number, number] = [center[0] + 0.01, center[1]];
    const north: [number, number] = [center[0], center[1] + 0.01];
    const [ex, ey] = toLocal(...east), [nx, ny] = toLocal(...north);
    expect(ey).toBeCloseTo(0, 6);
    expect(nx).toBeCloseTo(0, 6);
    expect(ex).toBeGreaterThan(0);
    expect(ny).toBeGreaterThan(0);
    expect(Math.abs(ex - haversine(center, east)) / ex).toBeLessThan(1e-3);
    expect(Math.abs(ny - haversine(center, north)) / ny).toBeLessThan(5e-3);
  });

  it('round-trips meters to lng/lat', () => {
    const toLocal = localFrame(center);
    for (const [x, y] of [[0, 0], [250, -40], [-1200, 3000]]) {
      const [lng, lat] = localToLngLat(center, x, y);
      const [x2, y2] = toLocal(lng, lat);
      expect(x2).toBeCloseTo(x, 6);
      expect(y2).toBeCloseTo(y, 6);
    }
  });

  it('the origin matrix takes local meters to the Mercator world (y flipped, z in Mercator units)', () => {
    const origin = new THREE.Matrix4();
    const toLocal = localFrame(center, origin);
    const p: [number, number] = [11.4, 47.28];
    const [x, y] = toLocal(...p);
    const w = new THREE.Vector3(x, y, 100).applyMatrix4(origin);
    const m = MercatorCoordinate.fromLngLat(p, 0);
    expect(w.x).toBeCloseTo(m.x, 12);
    expect(w.y).toBeCloseTo(m.y, 12);
    const [lng, lat, alt] = mercatorWorldToLngLat(w);
    expect(lng).toBeCloseTo(p[0], 9);
    expect(lat).toBeCloseTo(p[1], 9);
    expect(alt).toBeCloseTo(100, 0);
  });
});

describe('the pose (heading, scale, Y-up models)', () => {
  const front = new THREE.Vector3(0, 0, 1); // glTF's front
  const up = new THREE.Vector3(0, 1, 0); // glTF's up

  it('heading 0: the front faces north, up is up', () => {
    const m = poseMatrix(0, 0, 1, new THREE.Matrix4());
    const f = front.clone().transformDirection(m), u = up.clone().transformDirection(m);
    expect([f.x, f.y, f.z].map((v) => +v.toFixed(9) + 0)).toEqual([0, 1, 0]);
    expect([u.x, u.y, u.z].map((v) => +v.toFixed(9) + 0)).toEqual([0, 0, 1]);
  });

  it('heading turns clockwise seen from above: 90 east, 180 south, 270 west', () => {
    const dir = (h: number) => { const v = front.clone().transformDirection(poseMatrix(0, h, 1, new THREE.Matrix4())); return [v.x, v.y].map((n) => Math.round(n) + 0); };
    expect(dir(90)).toEqual([1, 0]);
    expect(dir(180)).toEqual([0, -1]);
    expect(dir(270)).toEqual([-1, 0]);
  });

  it('raises by z and scales about the base', () => {
    const m = poseMatrix(12, 30, 2.5, new THREE.Matrix4());
    const base = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
    const top = new THREE.Vector3(0, 4, 0).applyMatrix4(m); // 4 m up in the model
    expect(base.z).toBeCloseTo(12, 9);
    expect(top.z).toBeCloseTo(12 + 10, 9);
    expect(top.x).toBeCloseTo(0, 9);
  });
});

describe('the globe frame', () => {
  it('puts the local origin on the unit sphere at lng/lat, x east, y north, z up', () => {
    const lng = 23.6, lat = 46.77;
    const g = globeFrame(lng, lat, new THREE.Matrix4());
    const o = new THREE.Vector3(0, 0, 0).applyMatrix4(g);
    expect(o.length()).toBeCloseTo(1, 12);
    const back = globeWorldToLngLat(o);
    expect(back[0]).toBeCloseTo(lng, 9);
    expect(back[1]).toBeCloseTo(lat, 9);
    const east = globeWorldToLngLat(new THREE.Vector3(1000, 0, 0).applyMatrix4(g));
    const north = globeWorldToLngLat(new THREE.Vector3(0, 1000, 0).applyMatrix4(g));
    const up = globeWorldToLngLat(new THREE.Vector3(0, 0, 250).applyMatrix4(g));
    expect(east[0]).toBeGreaterThan(lng);
    expect(east[1]).toBeCloseTo(lat, 3);
    expect(north[1]).toBeGreaterThan(lat);
    expect(north[0]).toBeCloseTo(lng, 9);
    expect(up[2]).toBeCloseTo(250, 3);
    expect(haversine([lng, lat], [east[0], east[1]])).toBeCloseTo(1000, 0);
  });

  it("projects through a vertical perspective matrix built like MapLibre's: center to the middle, north up the screen", () => {
    // MapLibre 6's globe camera at pitch 0, bearing 0 (camera_math of the vertical perspective projection).
    const lng = 23.6, lat = 46.77, worldSize = 512 * 2 ** 14, w = 800, h = 600;
    const fov = 36.87, camDist = (h / 2) / Math.tan((fov * RAD) / 2);
    const rPx = worldSize / (2 * Math.PI) / (1 / Math.cos(lat * RAD));
    const proj = new THREE.PerspectiveCamera(fov, w / h, 0.5, camDist + rPx * 2).projectionMatrix;
    const mvp = proj.clone()
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -camDist))
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -rPx))
      .multiply(new THREE.Matrix4().makeRotationX(lat * RAD))
      .multiply(new THREE.Matrix4().makeRotationY(-lng * RAD))
      .multiply(new THREE.Matrix4().makeScale(rPx, rPx, rPx));
    const vp = mvp.multiply(globeFrame(lng, lat, new THREE.Matrix4()));
    const c = new THREE.Vector3(0, 0, 0).applyMatrix4(vp);
    expect(c.x).toBeCloseTo(0, 6);
    expect(c.y).toBeCloseTo(0, 6);
    const n = new THREE.Vector3(0, 100, 0).applyMatrix4(vp);
    const e = new THREE.Vector3(100, 0, 0).applyMatrix4(vp);
    expect(n.y).toBeGreaterThan(0);
    expect(Math.abs(n.x)).toBeLessThan(1e-6);
    expect(e.x).toBeGreaterThan(0);
    // 100 m is 100 m: the same on screen east and north at the center.
    expect(e.x * (w / 2) / (n.y * (h / 2))).toBeCloseTo(1, 3);
  });
});
