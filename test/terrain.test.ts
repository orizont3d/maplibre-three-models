// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
import { describe, expect, it, vi } from 'vitest';
import { groundAt, groundsKnown, readGrounds, TerrainRevision, type GroundMap } from '../src/terrain.js';

/** A map with a terrain whose DEM is in only where `dem` says, at `h` meters (MapLibre answers 0 elsewhere),
 *  shaped like MapLibre 6.2x (the DEM state next to the elevation). */
function terrainMap(dem: (lng: number) => boolean, h = 380, counter = { n: 0 }): GroundMap & { counter: { n: number } } {
  return {
    counter,
    queryTerrainElevation: ([lng]) => { counter.n++; return dem(lng) ? h : 0; },
    terrain: { getElevationAndDEMStateForLngLat: (ll) => (dem(ll.lng) ? { elevation: h, demState: 'loaded' } : { elevation: 0, demState: 'loading' }) },
    getZoom: () => 12.4,
  };
}

describe('groundAt', () => {
  it('0 on a map without terrain', () => {
    expect(groundAt({ queryTerrainElevation: () => null }, 23.6, 46.77)).toBe(0);
    expect(groundAt({}, 23.6, 46.77)).toBe(0);
  });

  it('null where the terrain has no DEM data yet (not the 0 MapLibre gives), the height where it has', () => {
    const m = terrainMap((lng) => lng > 23.6);
    expect(groundAt(m, 23.5, 46.77)).toBeNull();
    expect(groundAt(m, 23.7, 46.77)).toBe(380);
  });

  it('a real 0 m (sea level, DEM loaded) stays 0, not null', () => {
    const m: GroundMap = { queryTerrainElevation: () => 0, terrain: { getElevationAndDEMStateForLngLat: () => ({ elevation: 0, demState: 'loaded' }) } };
    expect(groundAt(m, 0, 0)).toBe(0);
  });

  it('outside the DEM (state "none") the ground is unknown: null, not 0', () => {
    const m: GroundMap = { queryTerrainElevation: () => 0, terrain: { getElevationAndDEMStateForLngLat: () => ({ elevation: 0, demState: 'none' }) } };
    expect(groundAt(m, 0, 0)).toBeNull();
  });

  it("passes the camera's tile zoom to the DEM state query", () => {
    const seen: number[] = [];
    const m: GroundMap = {
      queryTerrainElevation: () => 5,
      terrain: { getElevationAndDEMStateForLngLat: (_ll, z) => { seen.push(z); return { elevation: 5, demState: 'loaded' }; } },
      _camera: { projectedCamera: { tileZoom: 13 } },
      getZoom: () => 12.7,
    };
    groundAt(m, 0, 0);
    expect(seen).toEqual([13]);
    delete m._camera;
    groundAt(m, 0, 0);
    expect(seen).toEqual([13, 12]);
  });

  it('earlier MapLibre 6: the DEM test with the transform on the map camera', () => {
    const seen: unknown[] = [];
    const tr = { id: 'camera' };
    const m: GroundMap = {
      queryTerrainElevation: ([lng]) => (lng > 23.6 ? 380 : 0),
      terrain: { hasElevationForLngLat: (ll, t) => { seen.push(t); return ll.lng > 23.6; } },
      _camera: { transform: tr },
    };
    expect(groundAt(m, 23.5, 46.77)).toBeNull();
    expect(groundAt(m, 23.7, 46.77)).toBe(380);
    expect(seen).toEqual([tr, tr]);
  });

  it('a MapLibre without any DEM test keeps the plain reading', () => {
    expect(groundAt({ queryTerrainElevation: () => 0, terrain: {}, transform: {} }, 23.6, 46.77)).toBe(0);
  });
});

describe('TerrainRevision', () => {
  it("counts the terrain source's tiles and a new terrain, not the other sources", () => {
    const handlers: Record<string, (e?: unknown) => void> = {};
    const m = { getTerrain: () => ({ source: 'dem' }), on: (t: string, f: (e?: unknown) => void) => { handlers[t] = f; }, off: vi.fn() };
    const r = new TerrainRevision();
    r.watch(m);
    handlers.sourcedata({ sourceId: 'basemap', tile: {} });
    expect(r.value).toBe(0);
    handlers.sourcedata({ sourceId: 'dem', tile: {} });
    handlers.sourcedata({ sourceId: 'dem', isSourceLoaded: true });
    handlers.terrain();
    expect(r.value).toBe(3);
    r.unwatch();
    expect(m.off).toHaveBeenCalledTimes(2);
  });
});

describe('readGrounds', () => {
  it('reads only the unknown grounds when the terrain did not change, all when it did; nothing when all are known', () => {
    let demIn = false;
    const counter = { n: 0 };
    const m = terrainMap(() => demIn, 380, counter);
    const objs = [{ lng: 23.6, lat: 46.77, ground: null as number | null }, { lng: 23.61, lat: 46.77, ground: null as number | null }];
    expect(readGrounds(m, objs, true)).toBe(false);
    expect(objs.map((t) => t.ground)).toEqual([null, null]);
    demIn = true;
    expect(readGrounds(m, objs, false)).toBe(true);
    expect(objs.map((t) => t.ground)).toEqual([380, 380]);
    counter.n = 0;
    expect(readGrounds(m, objs, false)).toBe(false);
    expect(counter.n).toBe(0);
  });

  it('a known ground is kept while the terrain says nothing new; a full read after a change takes the new one', () => {
    let h = 380;
    const m: GroundMap = { queryTerrainElevation: () => h, terrain: { getElevationAndDEMStateForLngLat: () => ({ elevation: h, demState: 'loaded' }) } };
    const objs = [{ lng: 23.6, lat: 46.77, ground: 380 as number | null }];
    h = 395;
    expect(readGrounds(m, objs, false)).toBe(false);
    expect(objs[0].ground).toBe(380);
    expect(readGrounds(m, objs, true)).toBe(true);
    expect(objs[0].ground).toBe(395);
  });
});

describe('groundsKnown', () => {
  it('only what is in view must have its ground', () => {
    const objs = [{ lng: 1, lat: 0, ground: 5 }, { lng: 9, lat: 0, ground: null }];
    expect(groundsKnown(objs, (lng) => lng < 5)).toBe(true);
    expect(groundsKnown(objs, () => true)).toBe(false);
  });
});
