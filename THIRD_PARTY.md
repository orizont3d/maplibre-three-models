# Third-party notes

The code of this package is original work, MIT. No third-party source code is copied into it.

| Source | License | What is used |
| --- | --- | --- |
| three.js (`GLTFLoader`, `SkeletonUtils`, `GLTFExporter`, `BufferGeometryUtils`) | MIT | Imported at run time from the `three` peer dependency (the exporter and geometry utilities only in tests and the demo); not copied. |
| MapLibre GL JS | BSD-3-Clause | Imported from the `maplibre-gl` peer dependency. The globe frame (`globeFrame`) and the test's globe camera follow the unit-sphere convention of its vertical perspective projection, written after reading its source; no code copied. |
| Contributor Covenant 2.1 | CC BY 4.0 | The text of CODE_OF_CONDUCT.md. |
| MapLibre demo tiles and terrain (demo only) | see https://demotiles.maplibre.org | The demo's style and DEM tiles, loaded at run time; the elevation data is AW3D30 by JAXA, credited on the map. |
