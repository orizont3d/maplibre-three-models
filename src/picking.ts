// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// Picking: a screen point back through the frame's matrix (projection x anchor) into the anchor's local meters, as
// a ray the models' meshes are tested against.
import * as THREE from 'three';

const _inv = new THREE.Matrix4();
const _near = new THREE.Vector3();
const _far = new THREE.Vector3();

/**
 * Sets `raycaster` to the ray under the CSS pixel (`x`, `y`) of a `width` x `height` view drawn with `vp` (the
 * local-to-clip matrix of the frame). False when the matrix cannot be inverted.
 */
export function screenRay(raycaster: THREE.Raycaster, vp: THREE.Matrix4, x: number, y: number, width: number, height: number): boolean {
  if (!(width > 0 && height > 0)) return false;
  const nx = (x / width) * 2 - 1;
  const ny = 1 - (y / height) * 2;
  _inv.copy(vp);
  if (_inv.determinant() === 0) return false;
  _inv.invert();
  _near.set(nx, ny, -1).applyMatrix4(_inv);
  _far.set(nx, ny, 1).applyMatrix4(_inv);
  if (![_near.x, _near.y, _near.z, _far.x, _far.y, _far.z].every(Number.isFinite)) return false;
  const dir = _far.clone().sub(_near);
  const len = dir.length();
  if (!(len > 0)) return false;
  raycaster.set(_near, dir.divideScalar(len));
  raycaster.near = 0;
  raycaster.far = len;
  return true;
}

/** Whether `o` and all its parents up to (not including) `root`'s parent are visible. */
export function shownUpTo(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (!p.visible) return false;
    if (p === root) return true;
  }
  return true;
}
