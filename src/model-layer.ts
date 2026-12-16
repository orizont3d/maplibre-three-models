// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// glTF / GLB models and Three.js objects at lng/lat on a MapLibre map, as one custom layer in the map's own WebGL
// context (so the map's 3D content and terrain hide them where they should).
// - Each model has its own origin (its local meters to MapLibre's world); each frame draws relative to an anchor at
//   the view's center, so float32 on the GPU only sees small numbers.
// - A model stands on the terrain: hidden while its ground is unknown (null), shown once the DEM tile is in, seated
//   again when the terrain changes.
// - glTF animations run on an injectable clock (every frame a pure function of its time); with reduced motion they
//   rest on their first frame.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MLMap, MapMouseEvent } from 'maplibre-gl';
import { drawLayer } from './camera.js';
import { globeFrame, globeWorldToLngLat, localFrame, mercatorWorldToLngLat, poseMatrix, type ToLocal } from './frame.js';
import { disposeScene, mapRenderer, releaseMapRenderer } from './renderers.js';
import { groundsKnown, readGrounds, TerrainRevision, type Grounded, type GroundMap } from './terrain.js';
import { performanceClock, type Clock } from './clock.js';
import { systemReducedMotion } from './motion.js';
import { screenRay, shownUpTo } from './picking.js';
import type {
  GltfLoaderLike, InstancesOptions, ModelEvent, ModelEventType, ModelHandle, ModelHit, ModelLayerOptions,
  ModelListener, ModelOptions, ModelUpdate, PerInstance,
} from './types.js';

interface Gltf { scene: THREE.Object3D; animations: THREE.AnimationClip[] }
interface CacheEntry { promise: Promise<Gltf>; refs: number }

interface Instance extends Grounded { x: number; y: number; alt: number; heading: number; scale: number }

interface Entry extends Grounded {
  kind: 'model' | 'instances';
  id: string;
  name: string | undefined;
  /** Placed by the layer each frame (anchor-relative); holds `content`. */
  root: THREE.Group;
  content: THREE.Object3D;
  altitude: number;
  heading: number;
  scale: number;
  /** Local pose (ground + altitude, heading, scale, Y-up turn), recomputed when one of them changes. */
  pose: THREE.Matrix4;
  mercOrigin: THREE.Matrix4;
  globeOrigin: THREE.Matrix4;
  clips: THREE.AnimationClip[];
  mixer?: THREE.AnimationMixer;
  animation?: string | true;
  /** The url whose cached glTF this entry holds a reference to. */
  url?: string;
  /** Geometries the layer made for this entry (freed with it). */
  owned: THREE.BufferGeometry[];
  instances?: Instance[];
  meshes?: { mesh: THREE.InstancedMesh; bake: THREE.Matrix4 | null }[];
}

const _m = new THREE.Matrix4();
const _hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const _v = new THREE.Vector3();

function finiteLngLat(ll: readonly number[] | undefined): ll is [number, number] {
  return !!ll && ll.length >= 2 && Number.isFinite(ll[0]) && Number.isFinite(ll[1]) && Math.abs(ll[1]) <= 90;
}

function pick(v: PerInstance | undefined, i: number, dflt: number): number {
  if (v === undefined) return dflt;
  if (typeof v === 'number') return v;
  const x = v[i];
  if (!Number.isFinite(x)) throw new TypeError(`maplibre-three-models: per-instance value ${i} is missing or not a number`);
  return x;
}

/** glTF / GLB models and Three.js objects at a longitude and latitude on a MapLibre map: one custom layer drawn with
 *  Three.js in the map's own WebGL context. Throws when the options have no id. */
export class ModelLayer implements CustomLayerInterface {
  /** The MapLibre `CustomLayerInterface` id: the `id` of the options. */
  readonly id: string;
  /** The MapLibre `CustomLayerInterface` type: always 'custom'. */
  readonly type = 'custom' as const;
  /** The MapLibre `CustomLayerInterface` rendering mode: '3d', the models share the map's depth buffer. */
  readonly renderingMode = '3d' as const;
  /** The Three.js scene the models are in (add your own lights here when `lights: false`). */
  readonly scene = new THREE.Scene();

  private map?: MLMap;
  private renderer?: THREE.WebGLRenderer;
  private readonly camera = new THREE.Camera();
  private readonly anchor = new THREE.Matrix4();
  private readonly anchorInv = new THREE.Matrix4();
  private readonly vp = new THREE.Matrix4();
  /** The projection the last frame was drawn in, or null when nothing was drawn (no picking then). */
  private drawnAs: 'mercator' | 'globe' | null = null;
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, symbol>();
  private readonly cache = new Map<string, CacheEntry>();
  private readonly revision = new TerrainRevision();
  private seenRevision = -1;
  private readonly clock: Clock;
  private readonly loader: GltfLoaderLike;
  private readonly opts: ModelLayerOptions;
  private reduced: boolean;
  private media?: MediaQueryList;
  private readonly raycaster = new THREE.Raycaster();
  private readonly listeners: Record<ModelEventType, Set<ModelListener>> = { click: new Set(), mouseenter: new Set(), mouseleave: new Set() };
  private hovered: { id: string; hit: ModelHit } | null = null;
  private cursorBefore: string | null = null;

  constructor(options: ModelLayerOptions) {
    if (!options || typeof options.id !== 'string' || !options.id) throw new TypeError('maplibre-three-models: ModelLayer needs an id');
    this.opts = { lights: true, globe: true, cursor: true, reducedMotion: 'auto', ...options };
    this.id = options.id;
    this.clock = options.clock ?? performanceClock;
    this.loader = options.loader ?? new GLTFLoader();
    this.reduced = this.opts.reducedMotion === 'auto' ? systemReducedMotion() : !!this.opts.reducedMotion;
    if (this.opts.lights) {
      const sky = new THREE.HemisphereLight('#ffffff', '#5a5a5a', 1.6);
      sky.position.set(0, 0, 1);
      const sun = new THREE.DirectionalLight('#ffffff', 1.6);
      sun.position.set(-0.5, 0.6, 1);
      this.scene.add(sky, sun);
    }
  }

  // ---------------------------------------------------------------- MapLibre's side

  /** The MapLibre `CustomLayerInterface` hook when the layer is added: takes a Three.js renderer on the map's WebGL
   *  context, starts watching the terrain and the pointer (click, mousemove, mouseout), and follows
   *  prefers-reduced-motion when `reducedMotion` is 'auto'. */
  onAdd(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = mapRenderer(map, gl);
    this.revision.watch(map as never);
    map.on('click', this.onClick);
    map.on('mousemove', this.onMove);
    map.on('mouseout', this.onOut);
    if (this.opts.reducedMotion === 'auto' && typeof window !== 'undefined' && window.matchMedia) {
      this.media = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.media.addEventListener?.('change', this.onMedia);
      this.reduced = this.media.matches;
    }
  }

  /** The MapLibre `CustomLayerInterface` hook when the layer is removed: stops watching the pointer, the terrain and
   *  the reduced-motion setting, removes every model (freeing what the layer loaded for it) and releases the
   *  renderer. */
  onRemove() {
    const map = this.map;
    if (map) {
      map.off('click', this.onClick);
      map.off('mousemove', this.onMove);
      map.off('mouseout', this.onOut);
      this.setCursor(false);
    }
    this.media?.removeEventListener?.('change', this.onMedia);
    this.media = undefined;
    this.revision.unwatch();
    for (const id of [...this.entries.keys()]) this.remove(id);
    this.pending.clear();
    releaseMapRenderer(this.renderer);
    this.renderer = undefined;
    this.map = undefined;
    this.drawnAs = null;
    this.hovered = null;
  }

  /** The MapLibre `CustomLayerInterface` draw: seats the models on the terrain, places them around an anchor at the
   *  view's center, sets their animations to the clock and draws them. Draws nothing (and picks nothing) outside
   *  `minZoom` and `maxZoom`, or on the globe when `globe` is false. */
  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    this.drawnAs = null;
    const map = this.map;
    if (!this.renderer || !map || !this.entries.size) return;
    const zoom = map.getZoom();
    if (this.opts.minZoom !== undefined && zoom < this.opts.minZoom) return;
    if (this.opts.maxZoom !== undefined && zoom >= this.opts.maxZoom) return;
    const globe = args.defaultProjectionData.projectionTransition > 0;
    if (globe && !this.opts.globe) return;

    this.settleGrounds();
    const c = map.getCenter();
    if (globe) globeFrame(c.lng, c.lat, this.anchor);
    else localFrame([c.lng, c.lat], this.anchor);
    this.anchorInv.copy(this.anchor).invert();
    for (const e of this.entries.values()) this.place(e, globe);
    const animating = this.animate();
    drawLayer(this.renderer, this.scene, this.camera, args, this.anchor, this.vp);
    this.drawnAs = globe ? 'globe' : 'mercator';
    if (animating) map.triggerRepaint();
  }

  // ---------------------------------------------------------------- models

  /** Adds a glTF / GLB file (`url`) or a Three.js object at `lngLat`. Resolves once it is loaded and placed. Rejects
   *  on a missing or taken id, on options that are not valid, when the file fails to load, and when the model is
   *  removed while loading. */
  async add(options: ModelOptions): Promise<ModelHandle> {
    const { id } = options ?? ({} as ModelOptions);
    if (typeof id !== 'string' || !id) throw new TypeError('maplibre-three-models: a model needs an id');
    if (this.entries.has(id) || this.pending.has(id)) throw new RangeError(`maplibre-three-models: a model "${id}" is already on the layer`);
    if (!!options.url === !!options.object) throw new TypeError(`maplibre-three-models: model "${id}": give exactly one of url or object`);
    if (!finiteLngLat(options.lngLat)) throw new TypeError(`maplibre-three-models: model "${id}": lngLat must be [lng, lat] numbers`);
    this.checkPose(id, options);
    const token = Symbol(id);
    this.pending.set(id, token);
    let content: THREE.Object3D;
    let clips: THREE.AnimationClip[] = [];
    try {
      if (options.url) {
        const gltf = await this.load(options.url);
        if (this.pending.get(id) !== token) { this.release(options.url); throw new Error(`maplibre-three-models: model "${id}" was removed while loading`); }
        content = cloneSkinned(gltf.scene);
        clips = gltf.animations;
      } else {
        content = options.object!;
      }
    } catch (err) {
      if (this.pending.get(id) === token) this.pending.delete(id);
      throw err;
    }
    this.pending.delete(id);
    const e = this.entry('model', id, options.name, options.lngLat, options, content);
    e.clips = clips;
    e.url = options.url;
    try { this.setAnimation(e, options.animation); } catch (err) { this.drop(e); throw err; }
    this.entries.set(id, e);
    this.scene.add(e.root);
    this.map?.triggerRepaint();
    return this.handle(e);
  }

  /**
   * Adds many copies of one geometry (or of a glTF's meshes) as `THREE.InstancedMesh`, sharing one origin at the
   * first position; each instance stands on the terrain under it.
   */
  async addInstances(options: InstancesOptions): Promise<ModelHandle> {
    const { id } = options ?? ({} as InstancesOptions);
    if (typeof id !== 'string' || !id) throw new TypeError('maplibre-three-models: instances need an id');
    if (this.entries.has(id) || this.pending.has(id)) throw new RangeError(`maplibre-three-models: a model "${id}" is already on the layer`);
    const fromUrl = !!options.url;
    if (fromUrl === !!(options.geometry && options.material)) throw new TypeError(`maplibre-three-models: instances "${id}": give exactly one of url or geometry + material`);
    const positions = options.positions;
    if (!Array.isArray(positions) || !positions.length) throw new TypeError(`maplibre-three-models: instances "${id}": positions must be a non-empty array`);
    positions.forEach((p, i) => {
      if (!finiteLngLat(p as number[])) throw new TypeError(`maplibre-three-models: instances "${id}": position ${i} must be [lng, lat, altitude?] numbers`);
      if (p[2] !== undefined && !Number.isFinite(p[2])) throw new TypeError(`maplibre-three-models: instances "${id}": altitude ${i} is not a number`);
    });
    const center: [number, number] = [positions[0][0], positions[0][1]];
    const toLocal: ToLocal = localFrame(center);
    const instances: Instance[] = positions.map((p, i) => {
      const [x, y] = toLocal(p[0], p[1]);
      const scale = pick(options.scale, i, 1);
      if (!(scale > 0)) throw new RangeError(`maplibre-three-models: instances "${id}": scale ${i} must be above 0`);
      return { lng: p[0], lat: p[1], x, y, alt: p[2] ?? 0, heading: pick(options.heading, i, 0), scale, ground: null };
    });

    const token = Symbol(id);
    this.pending.set(id, token);
    const owned: THREE.BufferGeometry[] = [];
    const parts: { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; bake: THREE.Matrix4 | null }[] = [];
    try {
      if (fromUrl) {
        const gltf = await this.load(options.url!);
        if (this.pending.get(id) !== token) { this.release(options.url!); throw new Error(`maplibre-three-models: instances "${id}" were removed while loading`); }
        gltf.scene.updateMatrixWorld(true);
        const rootInv = gltf.scene.matrixWorld.clone().invert();
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          parts.push({ geometry: mesh.geometry, material: mesh.material, bake: rootInv.clone().multiply(mesh.matrixWorld) });
        });
        if (!parts.length) { this.release(options.url!); throw new Error(`maplibre-three-models: instances "${id}": ${options.url} has no mesh`); }
      } else {
        parts.push({ geometry: options.geometry!, material: options.material!, bake: null });
      }
    } catch (err) {
      if (this.pending.get(id) === token) this.pending.delete(id);
      throw err;
    }
    this.pending.delete(id);

    const group = new THREE.Group();
    const meshes = parts.map((p) => {
      const mesh = new THREE.InstancedMesh(p.geometry, p.material, instances.length);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      return { mesh, bake: p.bake };
    });
    const e = this.entry('instances', id, options.name, center, {}, group);
    e.url = options.url;
    e.owned = owned;
    e.instances = instances;
    e.meshes = meshes;
    e.ground = 0; // the group's anchor is not on the ground itself: each instance has its own
    this.poseInstances(e);
    this.entries.set(id, e);
    this.scene.add(e.root);
    this.map?.triggerRepaint();
    return this.handle(e);
  }

  /** Changes a model's place, pose, name or animation. Returns its handle, or null when there is no such model.
   *  Throws on a value that is not valid, on `url` or `object`, and for instances on anything but the name. */
  update(id: string, changes: ModelUpdate): ModelHandle | null {
    const e = this.entries.get(id);
    if (!e) return null;
    if ('url' in (changes as object) || 'object' in (changes as object)) throw new TypeError(`maplibre-three-models: model "${id}": url and object cannot change; remove and add it again`);
    if (e.kind === 'instances' && (changes.lngLat || changes.altitude !== undefined || changes.heading !== undefined || changes.scale !== undefined || changes.animation !== undefined)) {
      throw new TypeError(`maplibre-three-models: instances "${id}": only the name can change; remove and add them again`);
    }
    this.checkPose(id, changes);
    if (changes.lngLat !== undefined && !finiteLngLat(changes.lngLat)) throw new TypeError(`maplibre-three-models: model "${id}": lngLat must be [lng, lat] numbers`);
    // Every check before the first change: a refused update leaves the model as it was.
    const clip = 'animation' in changes ? this.clipFor(e, changes.animation) : null;
    if (changes.lngLat !== undefined) {
      e.lng = changes.lngLat[0];
      e.lat = changes.lngLat[1];
      e.ground = null;
      this.origins(e);
      if (this.map) readGrounds(this.map as unknown as GroundMap, [e], false);
    }
    if (changes.name !== undefined) e.name = changes.name;
    if (changes.altitude !== undefined) e.altitude = changes.altitude;
    if (changes.heading !== undefined) e.heading = changes.heading;
    if (changes.scale !== undefined) e.scale = changes.scale;
    if ('animation' in changes) this.setAnimation(e, changes.animation, clip);
    this.poseModel(e);
    this.map?.triggerRepaint();
    return this.handle(e);
  }

  /** Takes a model off the layer (and frees what the layer loaded for it). False when there was none. */
  remove(id: string): boolean {
    if (this.pending.delete(id)) return true;
    const e = this.entries.get(id);
    if (!e) return false;
    this.entries.delete(id);
    if (this.hovered?.id === id) { this.hovered = null; this.setCursor(false); }
    this.drop(e);
    this.map?.triggerRepaint();
    return true;
  }

  /** The models on the layer, in the order they were added. */
  models(): ModelHandle[] {
    return [...this.entries.values()].map((e) => this.handle(e));
  }

  /** One model's handle, or null. */
  get(id: string): ModelHandle | null {
    const e = this.entries.get(id);
    return e ? this.handle(e) : null;
  }

  /** True when every model (and instance) in view has its ground; reads the grounds first if due. */
  groundsReady(): boolean {
    const map = this.map;
    if (!map) return this.entries.size === 0;
    this.settleGrounds();
    const b = map.getBounds();
    const inView = (lng: number, lat: number) => b.contains([lng, lat]);
    for (const e of this.entries.values()) {
      if (!groundsKnown(e.instances ?? [e], inView)) return false;
    }
    return true;
  }

  /** Whether the animations rest on their first frame. */
  get reducedMotion(): boolean { return this.reduced; }

  /** Stops (true) or lets run (false) the animations, overriding the visitor's setting; kept when the layer is removed
   *  and added again. */
  setReducedMotion(on: boolean) {
    this.opts.reducedMotion = on;
    this.media?.removeEventListener?.('change', this.onMedia);
    this.media = undefined;
    this.reduced = on;
    this.map?.triggerRepaint();
  }

  // ---------------------------------------------------------------- picking and events

  /** The models under a point of the map (CSS pixels from its top left, as `e.point`), nearest first. */
  queryAt(point: { x: number; y: number }): ModelHit[] {
    const map = this.map;
    if (!map || !this.drawnAs) return [];
    const canvas = map.getCanvas();
    if (!screenRay(this.raycaster, this.vp, point.x, point.y, canvas.clientWidth, canvas.clientHeight)) return [];
    const best = new Map<string, ModelHit>();
    for (const e of this.entries.values()) {
      if (!e.root.visible) continue;
      for (const h of this.raycaster.intersectObject(e.content, true)) {
        if (!shownUpTo(h.object, e.root)) continue;
        const key = h.instanceId === undefined ? e.id : `${e.id}#${h.instanceId}`;
        if (best.has(key)) continue;
        const world = _v.copy(h.point).applyMatrix4(this.anchor);
        const [lng, lat, altitude] = this.drawnAs === 'globe' ? globeWorldToLngLat(world) : mercatorWorldToLngLat(world);
        best.set(key, {
          id: e.id, name: e.name, kind: e.kind, distance: h.distance, lngLat: [lng, lat], altitude, object: h.object,
          ...(h.instanceId !== undefined ? { instanceId: h.instanceId } : {}),
        });
      }
    }
    return [...best.values()].sort((a, b) => a.distance - b.distance);
  }

  /** Listens to `click`, `mouseenter` or `mouseleave` on the models. */
  on(type: ModelEventType, listener: ModelListener): this {
    this.listeners[type].add(listener);
    return this;
  }

  /** Stops a listener added with `on`. */
  off(type: ModelEventType, listener: ModelListener): this {
    this.listeners[type].delete(listener);
    return this;
  }

  private emit(type: ModelEventType, hit: ModelHit, originalEvent: MapMouseEvent) {
    const ev: ModelEvent = { type, id: hit.id, name: hit.name, hit, originalEvent };
    for (const f of [...this.listeners[type]]) f(ev);
  }

  private onClick = (e: MapMouseEvent) => {
    if (!this.listeners.click.size) return;
    const hit = this.queryAt(e.point)[0];
    if (hit) this.emit('click', hit, e);
  };

  private onMove = (e: MapMouseEvent) => {
    const hit = this.queryAt(e.point)[0] ?? null;
    const was = this.hovered;
    if (was && (!hit || hit.id !== was.id)) { this.hovered = null; this.emit('mouseleave', was.hit, e); }
    if (hit && (!was || was.id !== hit.id)) this.emit('mouseenter', hit, e);
    this.hovered = hit ? { id: hit.id, hit } : null;
    this.setCursor(!!hit);
  };

  private onOut = (e: MapMouseEvent) => {
    const was = this.hovered;
    this.hovered = null;
    this.setCursor(false);
    if (was) this.emit('mouseleave', was.hit, e);
  };

  private setCursor(on: boolean) {
    if (!this.opts.cursor || !this.map) return;
    const style = this.map.getCanvas().style;
    if (on && this.cursorBefore === null) { this.cursorBefore = style.cursor; style.cursor = 'pointer'; }
    else if (!on && this.cursorBefore !== null) { style.cursor = this.cursorBefore; this.cursorBefore = null; }
  }

  private onMedia = () => {
    this.reduced = !!this.media?.matches;
    this.map?.triggerRepaint();
  };

  // ---------------------------------------------------------------- inner workings

  private load(url: string): Promise<Gltf> {
    let c = this.cache.get(url);
    if (!c) {
      c = { promise: this.loader.loadAsync(url), refs: 0 };
      this.cache.set(url, c);
      c.promise.catch(() => { if (this.cache.get(url) === c) this.cache.delete(url); });
    }
    c.refs++;
    const entry = c;
    return entry.promise.catch((err) => { entry.refs--; throw err; });
  }

  private release(url: string) {
    const c = this.cache.get(url);
    if (!c) return;
    if (--c.refs > 0) return;
    this.cache.delete(url);
    c.promise.then((g) => disposeScene(g.scene, true), () => {});
  }

  private checkPose(id: string, o: { altitude?: number; heading?: number; scale?: number }) {
    if (o.altitude !== undefined && !Number.isFinite(o.altitude)) throw new TypeError(`maplibre-three-models: model "${id}": altitude must be a number`);
    if (o.heading !== undefined && !Number.isFinite(o.heading)) throw new TypeError(`maplibre-three-models: model "${id}": heading must be a number`);
    if (o.scale !== undefined && !(Number.isFinite(o.scale) && o.scale > 0)) throw new RangeError(`maplibre-three-models: model "${id}": scale must be above 0`);
  }

  private entry(kind: Entry['kind'], id: string, name: string | undefined, lngLat: [number, number], o: Partial<ModelOptions>, content: THREE.Object3D): Entry {
    const root = new THREE.Group();
    root.name = `model:${id}`;
    root.matrixAutoUpdate = false;
    root.add(content);
    content.traverse((x) => { x.frustumCulled = false; });
    const e: Entry = {
      kind, id, name, root, content, lng: lngLat[0], lat: lngLat[1], ground: null,
      altitude: o.altitude ?? 0, heading: o.heading ?? 0, scale: o.scale ?? 1,
      pose: new THREE.Matrix4(), mercOrigin: new THREE.Matrix4(), globeOrigin: new THREE.Matrix4(),
      clips: [], owned: [],
    };
    this.origins(e);
    if (this.map && kind === 'model') readGrounds(this.map as unknown as GroundMap, [e], false);
    this.poseModel(e);
    return e;
  }

  private origins(e: Entry) {
    localFrame([e.lng, e.lat], e.mercOrigin);
    globeFrame(e.lng, e.lat, e.globeOrigin);
  }

  private poseModel(e: Entry) {
    if (e.kind !== 'model') return;
    poseMatrix((e.ground ?? 0) + e.altitude, e.heading, e.scale, e.pose);
  }

  private poseInstances(e: Entry) {
    const list = e.instances!;
    for (const { mesh, bake } of e.meshes!) {
      list.forEach((it, i) => {
        if (it.ground === null) { mesh.setMatrixAt(i, _hidden); return; }
        poseMatrix(it.ground + it.alt, it.heading, it.scale, _m);
        _m.elements[12] += it.x;
        _m.elements[13] += it.y;
        if (bake) _m.multiply(bake);
        mesh.setMatrixAt(i, _m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
    }
  }

  /** Reads the grounds that are due: all of them when the terrain changed since the last read, else the unknown. */
  private settleGrounds() {
    const map = this.map as unknown as GroundMap | undefined;
    if (!map) return;
    const all = this.revision.value !== this.seenRevision;
    this.seenRevision = this.revision.value;
    for (const e of this.entries.values()) {
      if (e.instances) { if (readGrounds(map, e.instances, all)) this.poseInstances(e); }
      else if (readGrounds(map, [e], all)) this.poseModel(e);
    }
  }

  /** Sets the entry's root for this frame: anchor-relative origin x pose, hidden while its ground is unknown. */
  private place(e: Entry, globe: boolean) {
    const shown = e.ground !== null;
    e.root.visible = shown;
    if (!shown) return;
    e.root.matrix.copy(this.anchorInv).multiply(globe ? e.globeOrigin : e.mercOrigin).multiply(e.pose);
    e.root.matrixWorldNeedsUpdate = true;
  }

  /** The clip `animation` names (null for none). Throws, changing nothing, when the model has no such clip. */
  private clipFor(e: Entry, animation: string | true | undefined): THREE.AnimationClip | null {
    if (animation === undefined || (animation as unknown) === false) return null;
    const clip = animation === true ? e.clips[0] : e.clips.find((c) => c.name === animation);
    if (!clip) {
      const names = e.clips.map((c) => `"${c.name}"`).join(', ') || 'none';
      throw new RangeError(`maplibre-three-models: model "${e.id}": no animation ${animation === true ? '' : `"${animation}" `}(it has: ${names})`);
    }
    return clip;
  }

  private setAnimation(e: Entry, animation: string | true | undefined, clip = this.clipFor(e, animation)) {
    if (e.mixer) { e.mixer.stopAllAction(); e.mixer.uncacheRoot(e.content); e.mixer = undefined; }
    e.animation = animation;
    if (!clip) return;
    e.mixer = new THREE.AnimationMixer(e.content);
    e.mixer.clipAction(clip).play();
    e.mixer.setTime(0);
  }

  /** Sets every animation to the clock's time (or its first frame with reduced motion). True if any still moves. */
  private animate(): boolean {
    let any = false;
    const t = this.reduced ? 0 : this.clock.now();
    for (const e of this.entries.values()) {
      if (!e.mixer) continue;
      e.mixer.setTime(Number.isFinite(t) ? t : 0);
      any = true;
    }
    return any && !this.reduced;
  }

  private drop(e: Entry) {
    this.scene.remove(e.root);
    if (e.mixer) { e.mixer.stopAllAction(); e.mixer.uncacheRoot(e.content); }
    for (const g of e.owned) g.dispose();
    for (const m of e.meshes ?? []) m.mesh.dispose();
    e.root.remove(e.content);
    if (e.url) this.release(e.url);
  }

  private handle(e: Entry): ModelHandle {
    return {
      id: e.id, kind: e.kind, name: e.name, object: e.content, animations: e.clips.map((c) => c.name),
      lngLat: [e.lng, e.lat], ground: e.kind === 'instances' ? null : e.ground,
      count: e.instances?.length ?? 1,
    };
  }
}
