# Custom models and rigging

An agent can make a stone guardian, a flying insect or a machine, choose where it bends, and animate it. The creator opens **Assets → Rigs** in the same thread, inspects the actual model, switches motions, and requests changes while the viewer stays open. Export puts the model and its motions in one local Roblox file.

## Authoring

1. Call `rig_validate` with `{}` for instructions and a complete example. Design the silhouette first, with joints at the actual hinges and all geometry relative to those hinges.
2. Write `rigs/<slug>.rig.json` in the thread. Start with an empty clips array to check proportions, then add named motions. Keep the same filename when revising. The filename uses 1–64 lowercase letters or digits separated by single hyphens, excluding Windows device names.
3. Call `rig_validate` with `{"file":"beacon.rig.json"}`. Fix reported errors, then tell the creator where to look. A successful response identifies the model, joint and part counts, and available motions.
4. The creator can preview the bind pose and each motion, inspect the hierarchy and download the complete model. Open the export in Studio for the final check. No publishing or project code runs during preview.

## Format 1

```json
{
  "version": 1,
  "name": "Beacon",
  "rootHeight": 0,
  "joints": [
    {
      "name": "Base",
      "parent": "HumanoidRootPart",
      "offset": [0, 0, 0],
      "parts": [
        { "shape": "Block", "size": [2, 0.4, 2], "position": [0, 0.2, 0], "color": "#253653" }
      ]
    },
    {
      "name": "Lamp",
      "parent": "Base",
      "offset": [0, 0.4, 0],
      "parts": [
        {
          "shape": "Ball",
          "size": [1, 1, 1],
          "position": [0, 0.5, 0],
          "color": "#39ECCD",
          "material": "Neon"
        }
      ]
    }
  ],
  "clips": [
    {
      "name": "Pulse",
      "duration": 2,
      "loop": true,
      "tracks": [
        {
          "joint": "Lamp",
          "keys": [
            { "time": 0, "rotation": [0, 0, 0] },
            { "time": 1, "position": [0, 0.6, 0], "rotation": [0, 0, 0] },
            { "time": 2, "rotation": [0, 0, 0] }
          ]
        }
      ]
    }
  ]
}
```

Coordinates use studs with +Y up, +X right and −Z forward. All vectors have three finite components. Angles are degrees in XYZ order (Rx × Ry × Rz). The invisible HumanoidRootPart sits at [0, rootHeight, 0]. Each joint has an unrotated pivot relative to its parent pivot. Its animated world frame is the parent frame × translation(offset) × translation(key position) × rotation(key rotation). A part's center frame is the joint frame × translation(position) × rotation(rotation). The bind pose omits all key transforms, even if a motion has a nonzero first key.

| Field            | Constraints                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| name, rootHeight | Nonblank XML-safe display name up to 80 characters. Height 0–100.                                                                                                                                                                                                                                                                    |
| joints           | 1–48, parent first. Each parent is HumanoidRootPart or an earlier joint. Names are unique, start with an ASCII letter, then letters, digits or underscores, at most 40 characters. Reserve HumanoidRootPart. Offsets within ±100.                                                                                                    |
| parts            | Zero or more per joint, 1–192 total. Block, Ball or Cylinder. Size components 0.05–100. Ball has equal diameters. Cylinder runs along X with equal Y and Z. Position within ±100. Optional rotation within ±3600 defaults to zero. Required #RRGGBB color. Optional material is SmoothPlastic (default), Metal, Wood, Slate or Neon. |
| clips            | 0–12 uniquely named motions. Each has a display name, duration, loop and tracks, following [animation timing and interpolation](animations.md). Tracks target distinct existing joints, up to 48 per clip. Limit to 2,048 keys across the whole file.                                                                                |

Reject unknown fields, invalid UTF-8, invalid names and nonfinite numbers. Only read direct regular files in the verified worktree, excluding links and hard links. Limit each file to 256 KiB, the directory to 32 rigs and 1,024 entries. Never follow a supplied path. The whole model and its motions form one revision. Existing R6/R15 files and the 3D asset catalog continue to work independently.

## Viewer

Use the animation stage, timeline, play controls and camera gestures. Fit the actual geometry, including offset parts. Offer bind pose, motion picker, joint hierarchy and overlay, and selection of unanimated pivots. Default to the first authored clip when present. Provide two original built-in examples with different skeletons and at least two motions each. Prioritize project files, support examples without a thread, and keep the last valid model visible with a warning and export disabled during a broken edit. Clear deleted files and worktree state. Preserve the camera and clamp the playhead for edits to a selected motion. Poll only while visible, about every 2.5 seconds, without overlapping reads. Dispose replaced geometry, materials and input handlers. Localize controls in English and French.

## Studio handoff

Download a data-only .rbxmx Model. Use an anchored, hidden HumanoidRootPart as PrimaryPart, one invisible pivot Part per joint, and a [Motor6D](https://create.roblox.com/docs/reference/engine/classes/Motor6D) from parent to child with C0 equal to the offset and C1 identity. Weld visible parts to their pivot with the authored local frame. Only the root is anchored. Disable collisions. Include an [AnimationController and Animator](https://create.roblox.com/docs/reference/engine/classes/AnimationController) and all KeyframeSequences. Each sequence nests [poses](https://create.roblox.com/docs/reference/engine/classes/Pose) by driven part name, with identity root and the sampled local key transforms at the union of key times and both endpoints. Preserve loop flags. Escape names, use internal references and include no scripts, external resources or credentials. Verify the rig and sequences before using them in a game.

This version supports rigid articulated assemblies. Skin weights, arbitrary imported meshes, automatic rig inference, IK, effects attached to joints and publishing are separate work. Shading and lighting are approximate.

## Acceptance

- Validate geometry, limits, parent topology, track references, duplicate names, timing, malformed input, traversal and worktree isolation. Verify bind, parent rotation, keyed translation, backward seeking, clip switching and independent tracks.
- In the built desktop inspect both examples, an agent-authored file, a broken edit and its repair. Check framing, orbit, scrubbing, joint selection, themes and existing avatar playback.
- Parse the exported model and resolve every motor and weld. Compare rest geometry and sampled poses with the viewer, including a non-humanoid chain. Check Roblox deserialization and playback separately from XML structure.
