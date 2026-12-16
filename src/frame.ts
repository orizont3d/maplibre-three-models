// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The frames a model lives in. Every model has its own origin: a matrix from its local meters (x east, y north,
// z up, 1 unit = 1 m at the model's latitude) to MapLibre's world, in Mercator or on the globe. A frame draws with
// MapLibre's main matrix times a frame anchor near the view, and each model's matrix relative to that anchor is
// computed in float64, so the GPU (float32) only ever sees small numbers: precision stays good for models far apart.
import * as THREE from 'three';
import { MercatorCoordinate, type LngLatLike } from 'maplibre-gl';

/** The Earth radius MapLibre's globe uses, in meters. */
export const EARTH_RADIUS_M = 6371008.8;

const RAD = Math.PI / 180;

/** Lng/lat to a frame's local meters around its center (x east, y north; Mercator y grows southward, hence the flip). */
export type ToLocal = (lng: number, lat: number) => [number, number];

/**
 * The Mercator frame around `center`. With `origin`, also sets that matrix (local meters to MapLibre's Mercator
 * world: a translation to the center, scaled by a Mercator meter there, y flipped).
 */
export function localFrame(center: LngLatLike, origin?: THREE.Matrix4): ToLocal {
  const o = MercatorCoordinate.fromLngLat(center, 0);
  const s = o.meterInMercatorCoordinateUnits();
  origin?.makeTranslation(o.x, o.y, 0).multiply(new THREE.Matrix4().makeScale(s, -s, s));
  return (lng, lat) => {
    const p = MercatorCoordinate.fromLngLat([lng, lat], 0);
    return [(p.x - o.x) / s, -(p.y - o.y) / s];
  };
}

/** Local meters around `center` back to lng/lat (the inverse of `localFrame`'s function). */
export function localToLngLat(center: LngLatLike, x: number, y: number): [number, number] {
  const o = MercatorCoordinate.fromLngLat(center, 0);
  const s = o.meterInMercatorCoordinateUnits();
  const ll = new MercatorCoordinate(o.x + x * s, o.y - y * s, 0).toLngLat();
  return [ll.lng, ll.lat];
}

/**
 * The globe frame at `lng`/`lat`: local meters (x east, y north, z up from the sphere) to the globe world of
 * MapLibre's vertical perspective projection, a sphere of radius 1 centered on the planet. Writes `out`.
 */
export function globeFrame(lng: number, lat: number, out: THREE.Matrix4): THREE.Matrix4 {
  const k = 1 / EARTH_RADIUS_M;
  return out
    .makeRotationY(lng * RAD)
    .multiply(_m.makeRotationX(-lat * RAD))
    .multiply(_m.makeTranslation(0, 0, 1))
    .multiply(_m.makeScale(k, k, k));
}
const _m = new THREE.Matrix4();

/** A point of the globe world (unit sphere) back to lng/lat and meters above the sphere. */
export function globeWorldToLngLat(p: THREE.Vector3): [number, number, number] {
  const r = p.length();
  const lat = Math.asin(Math.max(-1, Math.min(1, p.y / r))) / RAD;
  const lng = Math.atan2(p.x, p.z) / RAD;
  return [lng, lat, (r - 1) * EARTH_RADIUS_M];
}

/** A point of the Mercator world back to lng/lat and meters above sea level. */
export function mercatorWorldToLngLat(p: THREE.Vector3): [number, number, number] {
  const c = new MercatorCoordinate(p.x, p.y, 0);
  const ll = c.toLngLat();
  return [ll.lng, ll.lat, p.z / c.meterInMercatorCoordinateUnits()];
}

/**
 * glTF and Three.js models are Y-up with their front on +Z; the map frame is Z-up with north on +Y. This turns the
 * first into the second: up stays up and the model's front faces north at heading 0.
 */
export const Y_UP_TO_Z_UP: Readonly<THREE.Matrix4> = new THREE.Matrix4()
  .makeRotationZ(Math.PI)
  .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

/**
 * A model's pose in its own frame: raised `z` meters, turned `heading` degrees clockwise from north (seen from
 * above), scaled, after the Y-up to Z-up turn. Writes `out`.
 */
export function poseMatrix(z: number, heading: number, scale: number, out: THREE.Matrix4): THREE.Matrix4 {
  return out
    .makeTranslation(0, 0, z)
    .multiply(_m.makeRotationZ(-heading * RAD))
    .multiply(_m.makeScale(scale, scale, scale))
    .multiply(Y_UP_TO_Z_UP);
}
