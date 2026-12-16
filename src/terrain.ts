// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The ground under the models.
// - A ground is known (a number) or not yet (null): without DEM data at the point the model is not drawn, rather
//   than drawn at 0 under the relief (null over wrong); it appears once the tile is in.
// - A layer reads its grounds again when the terrain's tiles change (a `sourcedata` of the terrain's source, a new
//   terrain) and while some ground is unknown; with nothing changed a read costs nothing.
import { LngLat } from 'maplibre-gl';

type DEMState = 'loaded' | 'loading' | 'none';

/** What the ground reads need of a map (MapLibre's Map has all of it; a test's map only part). */
export interface GroundMap {
  /** MapLibre's `Map.queryTerrainElevation`: the elevation at a point, or null on a map without terrain. */
  queryTerrainElevation?: (ll: [number, number]) => number | null;
  /** MapLibre's terrain (null or absent without one): read for the state of the DEM data at a point. */
  terrain?: {
    /** MapLibre 6.2x: the elevation with the state of the DEM data under it. */
    getElevationAndDEMStateForLngLat?: (ll: LngLat, tileZoom: number) => { elevation: number; demState: DEMState };
    /** Earlier MapLibre 6: whether the DEM data at the point has loaded. */
    hasElevationForLngLat?: (ll: LngLat, transform: never) => boolean;
  } | null;
  /** The map's zoom: its floor is the DEM tile zoom when no transform gives a `tileZoom`. */
  getZoom?: () => number;
  /** The map's transform: its `tileZoom`, and the transform the DEM test of earlier MapLibre releases needs. */
  transform?: { tileZoom?: number } | unknown;
  _camera?: { transform?: unknown; projectedCamera?: { tileZoom?: number } };
}

function tileZoomOf(m: GroundMap): number {
  const z = m._camera?.projectedCamera?.tileZoom ?? (m.transform as { tileZoom?: number } | undefined)?.tileZoom;
  if (typeof z === 'number' && Number.isFinite(z)) return z;
  return Math.floor(m.getZoom?.() ?? 0);
}

/** The ground at a point, in the map's meters (with the exaggeration): 0 on a map without terrain, null while the
 *  terrain has no DEM data there (MapLibre then answers 0, which is not the ground). */
export function groundAt(m: GroundMap, lng: number, lat: number): number | null {
  const h = m.queryTerrainElevation?.([lng, lat]);
  if (h === null || h === undefined || !Number.isFinite(h)) return 0;
  const t = m.terrain;
  if (t && typeof t.getElevationAndDEMStateForLngLat === 'function') {
    const r = t.getElevationAndDEMStateForLngLat(new LngLat(lng, lat), tileZoomOf(m));
    return r.demState === 'loaded' && Number.isFinite(r.elevation) ? r.elevation : null;
  }
  // The DEM test of earlier releases needs the transform the map draws with; without one a 0 passes as ground.
  const tr = m._camera?.transform ?? m.transform;
  if (t && typeof t.hasElevationForLngLat === 'function' && tr && !t.hasElevationForLngLat(new LngLat(lng, lat), tr as never)) return null;
  return h;
}

type Listener = (e?: unknown) => void;
/** What `TerrainRevision` needs of a map. */
export interface WatchMap {
  /** MapLibre's `Map.getTerrain`: the terrain specification (`source` is the id of its DEM source), or null. */
  getTerrain?: () => { source?: string } | null;
  /** MapLibre's `Map.on`: adds an event listener. */
  on: (type: string, f: Listener) => unknown;
  /** MapLibre's `Map.off`: removes an event listener. */
  off: (type: string, f: Listener) => unknown
}

/** Counts the changes of the terrain's tiles on a map: a layer reads its grounds again only when the count moved. */
export class TerrainRevision {
  /** The count: one more for each 'sourcedata' event of the terrain's DEM source with a tile or a loaded source, and
   *  for each 'terrain' event. */
  value = 0;
  private map?: WatchMap;
  private onData = (e?: unknown) => {
    const ev = e as { sourceId?: string; tile?: unknown; isSourceLoaded?: boolean } | undefined;
    const src = this.map?.getTerrain?.()?.source;
    if (src && ev?.sourceId === src && (ev.tile || ev.isSourceLoaded)) this.value++;
  };
  private onTerrain = () => { this.value++; };
  /** Starts counting on a map: the 'sourcedata' events of its terrain's DEM source and its 'terrain' events. */
  watch(m: WatchMap) { this.map = m; m.on('sourcedata', this.onData); m.on('terrain', this.onTerrain); }
  /** Stops counting (the count is kept). */
  unwatch() { this.map?.off('sourcedata', this.onData); this.map?.off('terrain', this.onTerrain); this.map = undefined; }
}

/** Something standing on the ground. */
export interface Grounded {
  /** Longitude, degrees. */
  lng: number;
  /** Latitude, degrees. */
  lat: number;
  /** The ground under it as `groundAt` gives it (meters, with the exaggeration), or null while not known. */
  ground: number | null
}

/** One read of the grounds: the objects whose ground is due (all of them when the terrain changed, else only the
 *  unknown ones) get `groundAt` again. Returns whether any ground changed. Pure but for the map's reads. */
export function readGrounds(m: GroundMap, objs: Iterable<Grounded>, all: boolean, eps = 0.05): boolean {
  let changed = false;
  for (const o of objs) {
    if (!all && o.ground !== null) continue;
    const g = groundAt(m, o.lng, o.lat);
    if (g === null ? o.ground !== null : o.ground === null || Math.abs(g - o.ground) > eps) { o.ground = g; changed = true; }
  }
  return changed;
}

/** Whether every object in view has its ground (an object out of view may wait). */
export function groundsKnown(objs: Iterable<Grounded>, inView: (lng: number, lat: number) => boolean): boolean {
  for (const o of objs) if (o.ground === null && inView(o.lng, o.lat)) return false;
  return true;
}
