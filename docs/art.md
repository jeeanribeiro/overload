# Rendering OVERLOAD

The station, pilots, segmented reactor, balloons, machinery and effects are original geometry built in [the renderer](../apps/web/src/lib/render/). No models, environment maps or sprite sheets are downloaded. The helmet serial decal comes from a small canvas texture. Contact shadows and the reactor halo use radial data textures.

## From simulation to screen

The simulation's `(x, y)` maps to Three.js `(x, 0, z)`. The vertical axis is reserved for the articulated pilots, moving machinery and effects. A 51° orthographic camera looks across the platform at a slight yaw. Input uses the same yaw to keep screen directions consistent. A perspective camera frames the close-up in the menu and lobby.

The deck reads `bounds`, `nextBounds`, `obstaclesAt` and `movingObstacle` from the shared simulation. The arrow beside the moving carriage compares its position with the position one second ahead. A segmented warning traces the next boundary during the last three seconds. When a new round begins, the safe rail moves to the authoritative edge and the old plates peel away below it. The diagnostic overlay draws the collision plane separately from the raised shells.

The renderer projects pilot labels into CSS pixels. Portrait framing follows the selected pilot horizontally with a bounded vertical adjustment. The UI pins a directional warning for a carrier outside the viewport. Short landscape screens reserve extra width for touch controls.

## The toy workshop

Bolt has a round headset and a single aerial. Echo has twin fins and a narrow visor. Tank has a wider brow, larger boots and armored shoulders. Cosmetic choices leave the collision radius unchanged. The head, torso, antenna, shoulders, lower arms and feet animate around their own pivots. A curved superellipse gives the visor a continuous bevel. The paint shader separates rubber, satin plastic, glass and emissive parts, with cool fill, a warm key light and orange bounce from the core.

The game shows the latest confirmed carrier immediately. Only confirmed event IDs trigger transient effects. A handoff launches a second pair of rings along a short arc. A pulse expands to the shared gameplay radius. Reduced motion keeps the hazard, shield and range cues visible while suppressing shake, extra camera easing, celebratory jumps, smoke and capsule launches.

## Frame budget and ownership

- One WebGL 2 renderer draws the visible scene in a single pass. Each rigid joint combines its primitives into one buffer with per-vertex paint values. Identical parts share geometry. [Three.js instancing](https://threejs.org/docs/pages/InstancedMesh.html) batches floor panels, rails, warnings and particle pools.
- The panels are ordered from the center outward. Shrinking changes the active instance count, and only the dropping row needs transform updates during the animation.
- The drawing buffer targets at most 2.5 million pixels, with DPR caps of 1.5 on larger screens and 1.65 on small screens. Sustained slow frames reduce particle density and resolution. Recovery uses a longer window to avoid oscillation. The simulation rate stays independent.
- The same graph survives rematches. The session owns the animation callback and context recovery. The render resource registry releases instance data, geometries, textures and materials before [renderer disposal](https://threejs.org/docs/pages/WebGLRenderer.html). Renderer statistics count the most recent pass. GPU timing is not inferred from frame intervals.
- [Scene tests](../apps/web/test/render.test.ts) cover projection, floor counts, repeated matches, effect deduplication and resource disposal without needing a browser. Browser tests exercise the actual WebGL path.
