// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import type * as THREE from 'three';
import type { MapMouseEvent } from 'maplibre-gl';
import type { Clock } from './clock.js';

/** Something that loads a glTF / GLB file: a `GLTFLoader` (set up with DRACO, KTX2 or Meshopt as needed). */
export interface GltfLoaderLike {
  /** Loads the file at `url`: resolves with its scene and its animation clips. */
  loadAsync(url: string): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }>;
}

/** Options of the `ModelLayer` constructor. */
export interface ModelLayerOptions {
  /** The layer's id on the map. */
  id: string;
  /** Not drawn (nor picked) below this zoom. */
  minZoom?: number;
  /** Not drawn (nor picked) at or above this zoom. */
  maxZoom?: number;
  /** The clock of the glTF animations, in seconds (default: the browser's). A video export gives its own. */
  clock?: Clock;
  /** Stop the animations on their first frame: true, false, or 'auto' (the visitor's prefers-reduced-motion; default). */
  reducedMotion?: boolean | 'auto';
  /** The loader for `url` models (default: a plain `GLTFLoader`). */
  loader?: GltfLoaderLike;
  /** Add a soft default light (hemisphere + sun). Default true; false to light the scene yourself via `layer.scene`. */
  lights?: boolean;
  /** Draw on the globe projection too (default true). False hides the models while the globe is shown. */
  globe?: boolean;
  /** Show a pointer cursor over a model (default true). */
  cursor?: boolean;
}

/** A model for `ModelLayer.add`. */
export interface ModelOptions {
  /** Unique within the layer. */
  id: string;
  /** A label for the model (events, lists, screen readers). */
  name?: string;
  /** A glTF / GLB file. One of `url` or `object`. */
  url?: string;
  /** A Three.js object, Y-up, 1 unit = 1 meter. It stays yours: the layer never disposes it. */
  object?: THREE.Object3D;
  /** Where the model stands: [longitude, latitude]. */
  lngLat: [number, number];
  /** Meters above the terrain (default 0: on the ground). */
  altitude?: number;
  /** Degrees clockwise from north, seen from above (default 0: the model's front, +Z in glTF, faces north). */
  heading?: number;
  /** Scale factor (default 1). */
  scale?: number;
  /** The glTF animation to play: its name, or true for the first one. */
  animation?: string | true;
}

/** The changes `ModelLayer.update` takes (for instances, only `name`). An `animation` key set to undefined stops the
 *  animation. */
export type ModelUpdate = Partial<Pick<ModelOptions, 'name' | 'lngLat' | 'altitude' | 'heading' | 'scale' | 'animation'>>;

/** Per-instance value: one for all, or one per position. */
export type PerInstance = number | readonly number[];

/** Many copies of one geometry (or of a glTF's meshes) for `ModelLayer.addInstances`. */
export interface InstancesOptions {
  /** Unique within the layer (models and instances share the ids). */
  id: string;
  /** A label for the instances (events, lists, screen readers). */
  name?: string;
  /** A glTF / GLB file whose meshes are instanced. One of `url` or `geometry` + `material`. */
  url?: string;
  /** Y-up geometry in meters; stays yours (the layer never disposes it). */
  geometry?: THREE.BufferGeometry;
  /** The material of `geometry` (or one per geometry group); stays yours (the layer never disposes it). */
  material?: THREE.Material | THREE.Material[];
  /** [longitude, latitude, meters above the terrain?] for each instance. */
  positions: readonly (readonly [number, number] | readonly [number, number, number])[];
  /** Degrees clockwise from north, seen from above: one for all, or one per position. Default 0. */
  heading?: PerInstance;
  /** Scale factor, above 0: one for all, or one per position. Default 1. */
  scale?: PerInstance;
}

/** A model (or a set of instances) on the layer, as the layer's methods return it: a snapshot taken then. */
export interface ModelHandle {
  /** The id it was added with. */
  readonly id: string;
  /** 'model' (from `add`) or 'instances' (from `addInstances`). */
  readonly kind: 'model' | 'instances';
  /** Its label, or undefined when it has none. */
  readonly name: string | undefined;
  /** The model's content (the glTF scene or your object); for instances, a group of `THREE.InstancedMesh`. */
  readonly object: THREE.Object3D;
  /** The names of the glTF animations (empty for objects and instances). */
  readonly animations: readonly string[];
  /** The anchor position. */
  readonly lngLat: [number, number];
  /** The terrain height under the model in meters, or null while the DEM there is not loaded (the model is then
   *  hidden). Always null for instances: each instance has its own ground. */
  readonly ground: number | null;
  /** How many instances (1 for a model). */
  readonly count: number;
}

/** A model under a point of the map, as `ModelLayer.queryAt` gives it. */
export interface ModelHit {
  /** The model's id. */
  id: string;
  /** The model's label, or undefined when it has none. */
  name: string | undefined;
  /** 'model' or 'instances'. */
  kind: 'model' | 'instances';
  /** Which instance, for instances. */
  instanceId?: number;
  /** Distance from the camera along the ray, in meters (approximate). */
  distance: number;
  /** Where the ray met the model. */
  lngLat: [number, number];
  /** Meters above sea level of that point (with the terrain exaggeration). */
  altitude: number;
  /** The mesh that was hit. */
  object: THREE.Object3D;
}

/** A pointer event on a model of the layer. */
export interface ModelEvent {
  /** Which event. */
  type: 'click' | 'mouseenter' | 'mouseleave';
  /** The model's id. */
  id: string;
  /** The model's label, or undefined when it has none. */
  name: string | undefined;
  /** The nearest hit (for mouseleave, the last hit seen on that model). */
  hit: ModelHit;
  /** The map's mouse event it came from. */
  originalEvent: MapMouseEvent;
}

/** The events `ModelLayer.on` listens to. */
export type ModelEventType = ModelEvent['type'];
/** A listener of `ModelLayer.on`. */
export type ModelListener = (e: ModelEvent) => void;
