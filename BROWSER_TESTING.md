# Browser testing

What to check by hand in the demo (`npm run demo`, then open the address it prints). Each release or change adds a section.

## US English names; a refused update changes nothing

1. Every public name is now in US English (`center`, `meters`, `color`, ...). The demo opens exactly as before: same place, same view, same colors and controls; the DevTools console shows no errors.
2. The refused update (an unknown animation) is not reachable from the demo; the unit tests cover it.

## Pause kept when the layer is removed and added again

The demo does not remove and add the layer, so the kept setting is covered by `test/model-layer.test.ts`. In the demo, check that nothing else changed:

1. Tick "Pause animations": the sails stop on their first pose. Untick: they turn again.
2. DevTools, Rendering panel, "Emulate CSS media feature prefers-reduced-motion: reduce", then reload: the sails start paused. Back to "No emulation", reload: they turn.

## 0.1.0: first release

1. The map opens near Innsbruck, tilted, with the hillshade. Models appear only once the terrain under them has loaded (no model at sea level under the relief, no model popping up from below).
2. Five houses and three windmills stand on the ground: no floating, no sinking, at a believable size (a house about 8 m wide, a windmill about 15 m tall).
3. The windmills' sails turn. Tick "Pause animations": they stop on their first pose. With the system setting "reduce motion" on, they start paused.
4. The forest of 2,000 trees stands on the slopes, each on its own ground; panning and zooming stay smooth.
5. Click a house, a windmill and a tree: the panel names it (a tree with its number) and its height above sea level. The cursor is a pointer over a model and not elsewhere.
6. Keyboard only: Tab to the list, Enter on a model flies to it and the panel announces it; the focus ring is visible.
7. Zoom out below 12: the models are not drawn. Zoom back in: they return.
8. "Show as globe", then zoom out and in through zoom 11 to 12: the models stay on their places on the globe (a slight slide during the blend is the known limit); clicking still names them.
9. Rotate and pitch the map: the models keep their headings relative to the map (a windmill faces the same way as before).
10. DevTools console: no errors or warnings from the layer.
