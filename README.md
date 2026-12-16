# @orizont3d/maplibre-three-models

Put glTF / GLB models and Three.js objects at lng/lat on any MapLibre map, at true scale in meters, standing on the terrain, with click and hover, thousands of instances and deterministic animations.

**Live demo:** https://orizont3d.github.io/maplibre-three-models/

Works with MapLibre GL JS. Not affiliated with or endorsed by the MapLibre project.
Part of the Orizont family, the open engine behind MapTheClouds Map Stories, by MapTheClouds.
Extracted from the Orizont engine (https://github.com/orizont3d/orizont).

## Install

```sh
npm install @orizont3d/maplibre-three-models maplibre-gl three
```

`maplibre-gl` (5 or 6) and `three` (0.170 or later) are peer dependencies.

## Example

```js
import { Map } from 'maplibre-gl';
import { ModelLayer } from '@orizont3d/maplibre-three-models';

const map = new Map({ container: 'map', style: 'https://demotiles.maplibre.org/style.json', center: [11.39, 47.27], zoom: 16, pitch: 60 });
const models = new ModelLayer({ id: 'models' });

map.on('load', async () => {
  map.addLayer(models);
  await models.add({ id: 'mill', name: 'Windmill', url: '/windmill.glb', lngLat: [11.39, 47.27], heading: 90, animation: true });
  models.on('click', (e) => console.log(e.name, e.hit.altitude));
});
```

## API

### `new ModelLayer(options)`

A MapLibre `CustomLayerInterface` (`renderingMode: '3d'`), drawn in the map's own WebGL context, so the map's 3D content hides the models where it should.

| Option | Default | |
| --- | --- | --- |
| `id` | required | The layer id. |
| `minZoom`, `maxZoom` | none | Not drawn (nor picked) below `minZoom` or from `maxZoom` up. |
| `clock` | the browser's | `{ now(): number }` in seconds, for the animations. `ManualClock` is included for video export. |
| `reducedMotion` | `'auto'` | `true` stops the animations on their first frame; `'auto'` follows `prefers-reduced-motion`. |
| `loader` | `GLTFLoader` | Anything with `loadAsync(url)`, such as a `GLTFLoader` set up with DRACO, KTX2 or Meshopt. |
| `lights` | `true` | A soft hemisphere light and a sun. With `false`, add your own to `layer.scene`. |
| `globe` | `true` | Draw on the globe projection too; `false` hides the models while the globe is shown. |
| `cursor` | `true` | A pointer cursor over a model. |

### Models

- `layer.add({ id, name?, url? | object?, lngLat, altitude?, heading?, scale?, animation? }): Promise<ModelHandle>`
  - `url`: a glTF / GLB file (loaded once per url, shared by every model that uses it). `object`: any `THREE.Object3D`; it stays yours, the layer never disposes it.
  - Models are Y-up with 1 unit = 1 meter, as glTF and Three.js are. The scale is a real meter at the model's latitude.
  - `altitude`: meters above the terrain (default 0, on the ground). `heading`: degrees clockwise from north, seen from above (at 0 the model's front, +Z, faces north). `scale`: a factor (default 1).
  - `animation`: a clip name, or `true` for the first one. An unknown name rejects with the names the file has.
- `layer.update(id, { name?, lngLat?, altitude?, heading?, scale?, animation? })`: the handle, or null when there is no such model.
- `layer.remove(id)`: true when there was one. Frees what the layer loaded for it.
- `layer.models()`, `layer.get(id)`: handles `{ id, kind, name, object, animations, lngLat, ground, count }`.
- `layer.groundsReady()`: true once every model in view has its ground (for an exporter waiting before a frame).
- `layer.setReducedMotion(on)`, `layer.reducedMotion`: a pause switch of your own (WCAG 2.2.2), kept when the layer is removed and added again.

### Instances

`layer.addInstances({ id, name?, url? | geometry + material, positions, heading?, scale? })` adds many copies as `THREE.InstancedMesh`, one draw call per mesh. `positions` is `[lng, lat, altitude?][]`; `heading` and `scale` are one number for all or one per position. The group shares one origin at its first position and every instance stands on its own ground. A `url` instances every mesh of the file. Your `geometry` and `material` stay yours.

### Picking and events

- `layer.queryAt({ x, y })`: the models under a point of the map (as `e.point`), nearest first: `{ id, name, kind, instanceId?, distance, lngLat, altitude, object }[]`.
- `layer.on(type, listener)`, `layer.off(type, listener)` for `'click'`, `'mouseenter'`, `'mouseleave'`. The listener gets `{ type, id, name, hit, originalEvent }`.

### Building blocks

Also exported for your own layers: `localFrame`, `localToLngLat`, `globeFrame`, `poseMatrix`, `setLayerCamera`, `drawLayer`, `mapRenderer` (one Three.js renderer per map context, shared by every layer), `withSettings`, `disposeScene`, `groundAt`, `readGrounds`, `TerrainRevision`.

## How it works

- Every model has its own origin: a matrix from its local meters (x east, y north, z up) to MapLibre's world. Each frame draws relative to an anchor at the view's center, with the model matrices worked out in double precision, so the GPU only sees small numbers and models stay steady even far apart.
- The ground: a model is hidden while the terrain has no DEM data under it (its ground is null) and shows once the tile loads; it is seated again when the terrain's tiles or the terrain change. Without terrain the ground is sea level.
- Animations are set to the clock's time on every frame (`AnimationMixer.setTime`), so a frame depends only on that time: a video export with its own clock renders the same frames every time.

## Accessibility

The models are drawn on the map canvas, which screen readers do not see. Give a text alternative: a list of the models (`layer.models()`, each with its `name`) with buttons that do what a click on the map does, and announce a selection in an `aria-live` region. The demo does this. Animations stop on their first frame for visitors who ask for reduced motion, and `setReducedMotion` gives you a pause control for everyone else.

Errors: a wrong argument throws at once, a `TypeError` for the wrong kind (a missing id, not a number, not a place) and a `RangeError` for a value not allowed (out of range, an unknown name); a failure while loading (a model removed before it loaded, a file with no mesh) rejects with an `Error`. Every message starts with `maplibre-three-models:`.

## Limits

- Globe: the models are placed on the globe with MapLibre's unit-sphere convention (MapLibre 6 no longer exposes a model matrix for the globe). While the map blends between globe and Mercator (around zoom 11 to 12) the models are placed on the globe and may slide slightly against the map. `globe: false` hides them on the globe instead.
- The models are drawn once, near the view; they do not repeat on the world copies across the antimeridian.
- An instance group is laid out in its own flat frame: keep a group within a few kilometers (on the globe the curvature is about 2 m at 5 km).
- No frustum culling (MapLibre's projection is not Three's); use `minZoom` / `maxZoom` and instances for large numbers.
- A model outside the terrain's DEM coverage has no known ground and stays hidden.
- The models cast no shadows on the map.
- Picking tests the meshes on the CPU (Three.js raycasting); very dense models cost more to pick.

## Demo

`npm run demo` builds a windmill GLB from code (`demo/make-glb.mjs`, no third-party asset), then serves a map with houses built in code, three animated windmills and a forest of 2,000 instanced trees on MapLibre's demo terrain (elevation data AW3D30 by JAXA, credited on the map).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the checks a change must pass and the sign-off. Please follow the [code of conduct](CODE_OF_CONDUCT.md), and report security issues privately as in [SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE](LICENSE). Notes on outside sources: [THIRD_PARTY.md](THIRD_PARTY.md).
