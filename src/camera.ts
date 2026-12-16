// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The camera of a Three.js custom layer on MapLibre's context: MapLibre's main matrix (world to clip), times the
// layer's own origin (its local meters to MapLibre's world), as the camera's projection; nothing else moves it.
import * as THREE from 'three';
import type { CustomRenderMethodInput } from 'maplibre-gl';

/** Sets the camera for this frame and gives back the matrix (projection x origin), written into `out`. */
export function setLayerCamera(camera: THREE.Camera, args: CustomRenderMethodInput, origin: THREE.Matrix4, out = new THREE.Matrix4()): THREE.Matrix4 {
  const vp = out.fromArray(args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>).multiply(origin);
  camera.projectionMatrix.copy(vp);
  camera.projectionMatrixInverse.copy(vp).invert();
  return vp;
}

/** One frame of a layer: its camera, a clean GL state (MapLibre leaves its own, not Three's), then the scene drawn. */
export function drawLayer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, args: CustomRenderMethodInput, origin: THREE.Matrix4, out?: THREE.Matrix4): THREE.Matrix4 {
  const vp = setLayerCamera(camera, args, origin, out);
  renderer.resetState();
  renderer.render(scene, camera);
  return vp;
}
