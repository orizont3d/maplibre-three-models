// SPDX-FileCopyrightText: 2026 Alexa Cristina (MapTheClouds)
// SPDX-License-Identifier: MIT
// The demo: a hamlet of houses built in code, three windmills from a GLB generated from code (animated), and a
// forest of 2,000 instanced trees, all standing on MapLibre's demo terrain.
import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ModelLayer, localToLngLat } from '../src/index.js';

const CENTER: [number, number] = [11.39085, 47.27574];

// MapLibre 6 runs its worker from its own module file; Vite gives its URL.
maplibregl.setWorkerUrl(workerUrl);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://demotiles.maplibre.org/style.json',
  center: CENTER,
  zoom: 15.2,
  pitch: 62,
  bearing: -20,
  maxPitch: 80,
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const picked = $('picked'), list = $('list'), status = $('status');

/** A pseudo random sequence with a seed: the same forest on every load. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

/** A house in meters, Y-up, front on +Z: walls and a pitched roof. */
function house(walls: string, roofColor: string, w = 8, d = 10, h = 5): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), new THREE.MeshStandardMaterial({ color: walls, roughness: 0.9 }));
  const shape = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.4, 0), new THREE.Vector2(w / 2 + 0.4, 0), new THREE.Vector2(0, h * 0.7)]);
  const roof = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: d + 0.8, bevelEnabled: false }).translate(0, h, -d / 2 - 0.4),
    new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.8 }),
  );
  g.add(body, roof);
  return g;
}

/** A tree, Y-up, 1 unit = 1 m: trunk and crown in one geometry with vertex colors (one draw call for them all). */
function treeGeometry(): THREE.BufferGeometry {
  const paint = (geo: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const n = geo.getAttribute('position').count;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    return geo;
  };
  const trunk = paint(new THREE.CylinderGeometry(0.3, 0.4, 3, 6).translate(0, 1.5, 0).toNonIndexed(), '#5b4636');
  const crown = paint(new THREE.ConeGeometry(2.4, 8, 7).translate(0, 7, 0).toNonIndexed(), '#2f5d34');
  return mergeGeometries([trunk, crown])!;
}

const layer = new ModelLayer({ id: 'models', minZoom: 12 });

const houses = [
  { id: 'house-1', name: 'House with a red roof', at: [-60, 40], heading: 20, walls: '#efe6d2', roof: '#a3402f' },
  { id: 'house-2', name: 'House with a gray roof', at: [-30, 70], heading: 110, walls: '#e2d8c8', roof: '#5e5e5e' },
  { id: 'house-3', name: 'Long barn', at: [10, 30], heading: 70, walls: '#cdb79a', roof: '#6b3e2e', w: 10, d: 22 },
  { id: 'house-4', name: 'Small cottage', at: [-90, -10], heading: 200, walls: '#f2eee6', roof: '#8a5a3c', w: 6, d: 7 },
  { id: 'house-5', name: 'House by the road', at: [40, -40], heading: 340, walls: '#e8e1d0', roof: '#a3402f' },
];
const mills = [
  { id: 'mill-1', name: 'Windmill on the hill', at: [-160, 160], heading: 225 },
  { id: 'mill-2', name: 'Windmill by the field', at: [120, 90], heading: 200 },
  { id: 'mill-3', name: 'Windmill at the edge', at: [150, -120], heading: 250 },
];

map.on('load', async () => {
  map.addSource('dem', { type: 'raster-dem', url: 'https://demotiles.maplibre.org/terrain-tiles/tiles.json', tileSize: 256 });
  map.addSource('hillshade', { type: 'raster-dem', url: 'https://demotiles.maplibre.org/terrain-tiles/tiles.json', tileSize: 256 });
  map.addLayer({ id: 'hillshade', type: 'hillshade', source: 'hillshade', paint: { 'hillshade-shadow-color': '#473b24' } });
  map.setTerrain({ source: 'dem', exaggeration: 1 });
  map.addLayer(layer);

  const added = await Promise.all([
    ...houses.map((h) => layer.add({
      id: h.id, name: h.name, object: house(h.walls, h.roof, h.w, h.d), heading: h.heading,
      lngLat: localToLngLat(CENTER, h.at[0], h.at[1]),
    })),
    ...mills.map((m) => layer.add({
      id: m.id, name: m.name, url: './windmill.glb', animation: 'spin', heading: m.heading,
      lngLat: localToLngLat(CENTER, m.at[0], m.at[1]),
    })),
  ]);

  // 2,000 trees in a band around the hamlet (none on the houses), each its own size and turn.
  const rnd = seeded(20261216);
  const positions: [number, number][] = [], scale: number[] = [], heading: number[] = [];
  while (positions.length < 2000) {
    const x = (rnd() - 0.5) * 1600, y = (rnd() - 0.5) * 1600;
    if (Math.hypot(x, y) < 230) continue;
    positions.push(localToLngLat(CENTER, x, y));
    scale.push(0.7 + rnd() * 0.7);
    heading.push(rnd() * 360);
  }
  const forest = await layer.addInstances({
    id: 'forest', name: 'Forest', geometry: treeGeometry(), material: new THREE.MeshLambertMaterial({ vertexColors: true }),
    positions, scale, heading,
  });

  // The keyboard (and screen reader) way to the same models: a list that flies to each.
  for (const h of [...added, forest]) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = h.kind === 'instances' ? `${h.name} (${h.count.toLocaleString('en-US')} trees)` : h.name ?? h.id;
    b.addEventListener('click', () => {
      picked.textContent = `Selected: ${b.textContent}`;
      map.flyTo({ center: h.lngLat, zoom: h.kind === 'instances' ? 14.5 : 17, essential: false });
    });
    li.append(b);
    list.append(li);
  }
  status.textContent = 'Models placed. A model appears once the terrain under it has loaded.';
});

layer.on('click', (e) => {
  picked.textContent = e.hit.instanceId !== undefined
    ? `Selected: ${e.name}, tree ${e.hit.instanceId + 1}, ${Math.round(e.hit.altitude)} m above sea level`
    : `Selected: ${e.name ?? e.id}, ${Math.round(e.hit.altitude)} m above sea level`;
});

const still = $<HTMLInputElement>('still');
still.checked = layer.reducedMotion;
still.addEventListener('change', () => layer.setReducedMotion(still.checked));

const projection = $<HTMLButtonElement>('projection');
projection.addEventListener('click', () => {
  const globe = projection.getAttribute('aria-pressed') !== 'true';
  map.setProjection({ type: globe ? 'globe' : 'mercator' });
  projection.setAttribute('aria-pressed', String(globe));
  projection.textContent = globe ? 'Show as flat map' : 'Show as globe';
});
