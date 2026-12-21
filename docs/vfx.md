# VFX preview

An agent makes an effect in its thread's worktree. A creator opens **Assets → VFX**, chooses the worktree and watches the effect immediately. Drag to orbit, pan to inspect the origin, zoom, reset the camera, pause, replay, slow down, scrub or hide a layer. A revised file updates the open preview without losing the camera. An invalid edit shows the filename and validation issue. Keep the last working version visibly marked as stale until the edit is fixed.

The desktop simulates a subset of Roblox effects locally. Use it to judge volume, color, motion and timing. Check the finished effect in Studio for lighting, textures, device limits and actual game behavior. Previewing never runs project scripts, fetches URLs, publishes assets or starts Studio. Animation, rig playback and automatic game integration are outside this milestone.

## Agent workflow

Call `vfx_validate` with `{}` for a complete example. Write a single JSON document per effect in the worktree root's `vfx/<slug>.vfx.json`. Use lowercase letters, digits and single hyphens, up to 64 characters before the suffix. Run `vfx_validate` with `{"file":"arc-flare.vfx.json"}` for that file, fix errors, then tell the creator where to look. Edit the same file when iterating. The viewer sees uncommitted changes. A thread sees only its own files. The viewer also offers a built-in example when no files exist.

To start from an existing effect, search **Assets → Community** for VFX and add an effect to the thread’s worktree. The resulting file follows the same format as an agent-authored effect.

## Controls

Left-drag to orbit, right-drag to pan and scroll to zoom. With the canvas focused, use the arrows to pan, Shift and the arrows to orbit, + and − to zoom, Home to frame the effect and Space to pause or play. Drag the timeline to pause at a specific instant. Switch the backdrop for contrast. Toggle layers independently to inspect overlapping bursts.

The visible panel checks the selected worktree every 2.5 seconds after each response. A repair replaces the last good effect at the same playback time, clamped to the new duration. Use the frame button after changing the origin or scale. Switching files starts a new preview.

## Format 1

All distances are in studs, times in seconds, angles in degrees. +Y is up. A vector is an array of three numbers. A range is a pair [minimum, maximum]. A sequence is an array of [normalized age, value] pairs with strictly increasing times from 0 to 1 inclusive. Interpolate linearly. Colors are #RRGGBB. Transparency 0 is opaque and 1 is invisible.

- The document contains version (1), name, duration (0.1–15, total playback including fades), seed (unsigned 32-bit integer) and layers (1–32).
- Every layer has kind, unique name, start (inclusive), end (exclusive), color and transparency sequences. Optional lightEmission (0–1) blends toward additive rendering. Start and end are inside the playback duration. Particles and trails can fade beyond end, clipped at duration.
- A particle layer has kind "particles", position, direction (nonzero vector), spread (cone half-angle 0–180), burst (count at start), rate (particles per second while active), lifetime and speed ranges, acceleration vector, drag (velocity loss in halvings per second), size sequence (diameter), rotation and rotSpeed ranges, and texture ("glow", "spark", "smoke", "ring" or "disc"). The emitter stays fixed. Choose velocity, lifetime and rotation once per birth. Draw camera-facing sprites.
- A beam layer has kind "beam", from and to vectors, width0 and width1 in studs. Color and transparency run along the line. Draw a tapered camera-facing ribbon between the two attachments.
- A trail layer has kind "trail", path (a sequence of vectors over the active interval), lifetime (seconds of history) and width (sequence in studs). Sample the moving point, drawing a ribbon behind it. Color, transparency and width run from newest to oldest by age. Let the tail expire after emission stops.

Only lightEmission is optional. Reject unknown fields, invalid ranges, oversized files (over 128 KiB), more than 4096 particle births total and unbounded geometry. Read up to 32 regular effects directly under vfx, with at most 1024 directory entries. Skip links and never resolve user input as an arbitrary path. Sequences accept 2–32 keys, or up to 128 for a trail path. See the [schema](../packages/contracts/src/vfx.ts) for numeric bounds.

## Simulation and limits

Sample birth attributes from the seed and layer index. Emit the burst at start and periodic births one interval later, stopping before end. Integrate constant acceleration and exponential drag analytically so skipping frames or seeking backward gives the same result. Approximate [Roblox particle emitters](https://create.roblox.com/docs/effects/particle-emitters) with fixed origins, a circular cone and procedural texture presets. Beams are straight. A trail follows a piecewise linear path. The file specifies the preview, not a Roblox instance hierarchy.

Draw layers in document order and sort particles within each layer from far to near. Limit projected particle area to 12 viewport equivalents per frame to bound overdraw when zoomed into dense smoke or flashes. Show a warning when this drops particles. The preview does not model collisions, wind, game lighting, arbitrary texture assets or custom Luau.

## Acceptance

1. Validate agent-authored data, report the offending layer on errors and isolate worktrees. Handle a missing directory, deletion, partial writes and invalid data alongside valid files.
2. Show a layered effect in the built desktop. While paused, orbit and pan without advancing time. Scrub back to the same time and see the same particles. Verify replay, layer visibility and live edits.
3. Bound simulation and resource use. Suspend playback when hidden. Release graphics and input resources on close. Show a useful failure if WebGL is unavailable.
