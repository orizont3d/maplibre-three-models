# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-25

First public release.

### Added

- `ModelLayer`: a MapLibre custom layer for glTF / GLB files and Three.js objects at lng/lat, at true meter scale, each with its own origin.
- Seated on the terrain: hidden while the ground under a model is unknown, shown once its DEM tile loads, seated again when the terrain changes.
- Picking with `queryAt`, and `click`, `mouseenter`, `mouseleave` events with a pointer cursor.
- `addInstances`: many copies as `THREE.InstancedMesh`, each instance on its own ground.
- glTF animations on an injectable clock (deterministic frames for video export), resting on their first frame with reduced motion.
- Globe projection support.

[0.1.0]: https://github.com/orizont3d/maplibre-three-models/releases/tag/v0.1.0
