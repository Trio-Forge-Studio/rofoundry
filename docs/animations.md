# Animation authoring and preview

An agent creates a motion in its thread. The creator opens **Assets → Animations**, selects the worktree and watches the clip on a jointed R6 or R15 mannequin. They can look from the side, slow down, inspect a planted foot, ask for a revision and see the updated motion in the same camera. The game plays the same file, and **Accept** puts the clip on Roblox for the published game. No preview requires Studio, a network connection or execution of project code.

## Authoring loop

1. Call `animation_validate` with `{}` for the format, both rig vocabularies and a working example. Choose the rig that the game uses.
2. Write one UTF-8 JSON document per clip to `animations/<slug>.animation.json` in the current thread. Use a lowercase slug of 1–64 letters and digits separated by single hyphens. Avoid reserved Windows device names.
3. Call `animation_validate` with the basename, for example `{"file":"greeting.animation.json"}`. A valid file returns one image with eight poses from the front and the same eight from the rig's right side. Left limbs are blue, right limbs orange, and a dark visor marks the face. The result gives the time of each pose, the grid spacing and the front camera, relative to HumanoidRootPart. Revise the file until the image matches the request.
4. Play the clip from the feature that the creator asked for. Prove it with a `playtest` that triggers the feature as a player would, films it and compares the frames with the image.
5. Point the creator to the clip, say how to trigger it in the game and end the turn. The creator accepts it or sends a comment, and either one arrives as a message in the thread. Revise the same file for feedback.

## In the game

Rojo turns `animations/<slug>.animation.json` into a ModuleScript under `ReplicatedStorage.Animations`. Game code plays it with `playAnimation("<slug>", character)` from the starter's [`src/shared/animation.ts`](../packages/game-template/template/src/shared/animation.ts), which returns the AnimationTrack. In a game made before this player existed, `animation_validate` with `{}` returns the player's source and the Rojo mapping for the agent to add.

- In Studio, the player builds a KeyframeSequence from the file and registers it with [KeyframeSequenceProvider](https://create.roblox.com/docs/reference/engine/classes/KeyframeSequenceProvider). The agent and the creator can test a clip before anything uploads. Roblox only allows this in Studio.
- A published game plays the upload. Without one, `playAnimation` warns and returns nothing.
- Roblox only plays an animation in games that belong to its creator, so upload to the user or group that owns the game.

## Accept

**Accept** converts the clip on screen to a KeyframeSequence and uploads it to Roblox as an Animation, with the project's Open Cloud key. The server first compares the clip's digest with the one the creator saw, and refuses a clip that changed. It then writes `animations/<slug>.roblox.json`:

```json
{ "animationId": "123456789", "sha256": "…" }
```

The digest covers the parsed clip, so formatting and line endings do not matter. The message asks the agent to check that a feature plays the clip and that a playtest proved it. The agent then commits this file with the clip, and Rojo gives the ID to the game. After an edit, the published game keeps the accepted version and the viewer offers **Accept** again. Roblox cannot replace the content of an Animation, so each accepted version gets a new ID.

A failed upload is safe to retry: see [Uploads](spec.md#uploads).

Run `vp run verify:animation <output folder> [folder of .animation.json files]` to play clips in a hidden Studio. It compares every joint with the preview, fails above half a degree, and saves one image of the preview and one of the game for each clip. Keep its images out of the repository.

## Format 1

```json
{
  "version": 1,
  "name": "Greeting",
  "rig": "R15",
  "duration": 1.2,
  "loop": false,
  "tracks": [
    {
      "joint": "RightUpperArm",
      "keys": [
        { "time": 0, "rotation": [0, 0, 0] },
        { "time": 0.4, "rotation": [20, 0, 115] },
        { "time": 0.8, "rotation": [20, 0, 115] },
        { "time": 1.2, "rotation": [0, 0, 0] }
      ]
    }
  ]
}
```

The clip names each driven part by its Roblox part name. Each part can appear in at most one track. HumanoidRootPart is the fixed parent. Animate Torso or LowerTorso to move the body relative to that root.

| Rig | Pose hierarchy below HumanoidRootPart                                                                                                                                                                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R6  | Torso → Head, Left Arm, Right Arm, Left Leg, Right Leg                                                                                                                                                                  |
| R15 | LowerTorso → UpperTorso → Head. Each side branches from UpperTorso through UpperArm → LowerArm → Hand and from LowerTorso through UpperLeg → LowerLeg → Foot. Prefix each limb part with Left or Right, without spaces. |

Use the neutral parent part's axes at the joint. X points right, Y up, and the rig faces −Z. Rotation is [x, y, z] in degrees, composed as Rx × Ry × Rz. Optional position is [x, y, z] in studs, defaults to zero and precedes rotation. The transform acts around the rest pivot. Apply the parent transform before the child's local transform. Convert these offsets to motor coordinates at export, including the rotated R6 bind frames.

Sample each track independently. Hold its first and last pose outside the keyed interval. Untracked parts keep their rest offsets and inherit the parent's motion. Interpolate position linearly and rotation by shortest-path quaternion slerp. Add intermediate keys for spins over 180°. Scrubbing exactly to duration shows the final pose. Playback wraps only with looping enabled. A seamless loop needs matching endpoint poses.

Reject unknown fields and non-finite numbers. Require a nonblank name of up to 80 characters valid in XML 1.0, duration of 0.1–30 seconds, at least one track, 1–256 keys per track and at most 2,048 total keys. Times increase strictly within [0, duration]. Each rotation component is within ±3,600° and position within ±100 studs. Limit a file to 256 KiB and a directory to 32 clips and 1,024 entries. Only read regular files directly under the verified worktree's animations directory. Skip links, including hard links. Never treat a tool argument as an arbitrary path.

## Viewer

Show original examples for both rigs, even without an active thread. List project clips by filename with rig, duration and validation status. Prefer the first valid project clip. A failed edit leaves the previous pose visible with a stale warning and disables export. Keep the camera and playhead when the same clip is repaired, clamping time to its new duration. Forget cached poses when a file disappears or the worktree changes. Poll only while visible, about every 2.5 seconds, without overlapping reads.

Use a perspective camera, floor grid, contact shadow and studio lighting. Drag to orbit, right-drag to pan, scroll to zoom and reset to reframe. Offer a light and dark stage, joint overlay, play, pause, replay, loop override, speed, single-frame steps at 30 fps and a scrubber with key times. Show the selected track and let the creator jump to its keys and identify the moving joint. Support keyboard navigation and a clear retry when WebGL fails. Release graphics and input resources on close.

## KeyframeSequence

The upload, the local `.rbxmx` export and the game's player all follow these rules. Export the authored sequence with its name, loop flag and exact duration. Include the union of key times plus both endpoints, sampling the full pose hierarchy at each instant. Keep the HumanoidRootPart pose at identity. Use linear easing and nested Pose instances named after their driven parts. Write data only, escape XML and exclude scripts, external references and credentials. Follow the [KeyframeSequence](https://create.roblox.com/docs/reference/engine/classes/KeyframeSequence) and [Pose](https://create.roblox.com/docs/reference/engine/classes/Pose) hierarchy.

The viewer approximates standard block rigs. For models with their own geometry and joints, use [Assets → Rigs](custom-rigs.md). Avatar scaling, physics, IK, animation blending, custom easing, retargeting, marketplace imports and a manual pose editor are separate concerns. Verify timing and contacts on the target avatar in Studio.

## Acceptance

- Validate good clips on both rigs, report malformed tracks and isolate worktrees. A hostile filename or symlink cannot read another file.
- Check rest, interpolation, independent track clocks, parent inheritance, looping and exact endpoints. Seeking backward reproduces the same pose.
- Exercise both rigs in the built desktop. Pause, orbit, scrub, step, switch clips, edit and repair a file. Confirm light and dark layouts and that VFX still works.
- Parse exported XML for both rigs. Compare hierarchy, duration, key times and representative motor transforms with the sampled poses. Run `verify:animation` for the same comparison in a real Studio.
