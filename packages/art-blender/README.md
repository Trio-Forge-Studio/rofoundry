# RoFoundry Blender SDK

Check `art_inspect` after every motion edit. The `motion` report measures the largest change between exported samples in degrees and studs, with the joint and time in seconds. It includes parent motion. Inspect unexpected peaks around that time. A still clip has zero changes. For loops, check the last-to-first seam separately and match velocities on both sides. During a planted contact compare `sample_pose` positions at the start, middle and end of the hold.

Run the SDK with Blender 5.3 from any working directory.

```text
blender --background --factory-startup --disable-autoexec --python /path/to/runner.py -- /path/to/job
```

Put a UTF-8 `job.json` in the job directory.

```json
{ "kind": "animation", "preset": "R6", "name": "Sidestep", "loop": true, "seed": 42 }
```

Add `"priority"` to an animation to set how it mixes with others: `Idle`, `Movement`, `Action` (default), `Action2`, `Action3` or `Action4`. Add `"probe": true` to run `edit.py` and write only the scene facts and the printed output. Nothing else is saved.

Set `kind` to `model` or `animation`. Choose `R6`, `R15`, `Static` or `Custom` for `preset`. `Static` supports model jobs. R6 and R15 start with measured avatar pivots and a skinned block mannequin. Static starts with an empty scene. Custom starts with a two-joint weighted mesh that can be replaced with a custom armature and geometry.

- Provide `source.blend` to reopen a scene. Existing objects, Actions and constraints are available to the edit.
- Provide `edit.py` to edit the opened or generated scene. Copy the appropriate [example](examples/) into the job directory to try it. Run authored Python only in the caller's isolated Blender process. `--disable-autoexec` disables startup scripts in opened scenes.
- Provide `model.blend` for an animation to use that model's armature and geometry. With `source.blend`, the SDK evaluates the Action in the source, checks the model's skeleton, then bakes a preview on the supplied model. The saved source still comes from `source.blend`.

## Outputs

| File           | Contents                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| `result.blend` | Editable source with its active Action and packed images                                                    |
| `preview.glb`  | Embedded, Y-up preview with the rig in rest pose for model jobs and a sampled Action for animation jobs     |
| `export.fbx`   | Binary model FBX with embedded textures and rest skeleton, when present                                     |
| `export.rbxmx` | Roblox KeyframeSequence for animation jobs, with loop, priority, markers and the keys that the motion needs |
| `sheet.png`    | Six views of a model, or eight moments of an animation from the front and from the right side               |
| `info.json`    | Name, rig ID, duration in seconds, exported joints, bind frames, scene facts and build facts                |
| `output.txt`   | What `edit.py` printed, up to the last 16,000 characters                                                    |
| `poses.json`   | Animation samples at about 60 Hz with exact endpoints, expressed as part CFrames relative to the root       |

`poses.json` is an array of `{time, joints}` objects. Each joint value is `[x,y,z,r00,r01,r02,r10,r11,r12,r20,r21,r22]`. Each entry in `info.skeleton` supplies the joint's parent, armature-space `rest` pivot and `part` frame in Roblox axes, plus Roblox Motor6D `c0` and `c1`. Standard R6 and R15 jobs use versioned preset identities. Custom jobs identify the export hierarchy and rest frames with a signature derived independently of meshes and materials.

Blender uses +Z up and +Y forward. The Roblox and GLB world axes are +Y up and −Z forward. Native Blender GLB bone nodes retain Blender local axes. To compare a GLB node with `poses.json`, postmultiply both the bone world matrix and the root world matrix by `info.previewBoneToRoblox` (a +90° X rotation). Then take the bone relative to the root and postmultiply by `inverse(rest) × part`. A custom armature without a `HumanoidRootPart` bone uses the armature origin and axes as its root.

The KeyframeSequence stores pose offsets in the motor frames. R6 uses rotated shoulder, hip, neck and root motor frames. Animation scenes must keep the `HumanoidRootPart` bone fixed. Animate its children for posing and translation relative to the root. Pose CFrames require rigid transforms. The Action's manual frame range, when enabled, determines the clip bounds. Enable `loop` for playback and author the endpoint pose to match the first pose for a seamless cycle.

The KeyframeSequence keeps the samples that the motion needs, within 0.05 degrees and 0.001 studs of the 60 Hz samples. A file can hold 100,000 sampled poses and 20 MB. Shorten the clip or animate fewer joints if it exceeds one of them.

## Colors, scene facts and render

A MeshPart shows one texture and its vertex colors. Roblox ignores the other parts of a Blender material. The runner bakes the base color of each material into the vertex colors, so an object can use several plain materials. An object can use one image. Split an object that needs two. Roughness, metal, emission, transparency and procedural nodes do not reach the game. The scene facts warn about the last four.

The scene facts list each object with its triangles, center, size, materials and bone, then the materials and the warnings. An object can have 1 to 20,000 triangles.

The render shows the colors that the game shows. A pink face points away from the viewer. Roblox does not draw it, so recalculate the normals or add the missing side.

## FBX for Roblox

The FBX targets the Open Cloud importer. One centimeter in this FBX represents one stud. For a Blender round trip use `global_scale=100.0`, `primary_bone_axis="Z"` and `secondary_bone_axis="X"` on import. Use GLB for interchange with other tools.

Rigid bone attachments become meshes weighted to one bone in the FBX. The editable scene keeps the bone parent. In the game, `loadModel` returns the model that holds the AnimationController. For the Custom example, compare `Bone.TransformedWorldCFrame` relative to the imported `RootPart.CFrame` with the Blender samples. The importer rotates the local axes of the root bone.

## Editing with Python

`edit.py` has the Blender `bpy` module, `Vector`, `Matrix`, `Euler` and `Quaternion`. It also receives `job` (a dictionary), `job_dir` (a `pathlib.Path`), `scene`, `rig` (the current armature or `None`), `seed`, `rng` (seeded from the job), and `ROOT` (the name `HumanoidRootPart`). The normal Blender APIs remain available.

| Function                                                                        | Use                                                                                                                                                                                     |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `material(name, color, metallic=0, roughness=0.55)`                             | Create a Principled material from linear RGB or RGBA values                                                                                                                             |
| `box(name, size, location=(0,0,0), mat=None, bevel=0)`                          | Add a mesh with Blender-world dimensions and position in studs                                                                                                                          |
| `create_rig(name, bones)`                                                       | Create and select a custom armature. Use `(name, parent_name_or_None, head, tail)` tuples in parent-first order                                                                         |
| `use_rig(rig)`                                                                  | Set the scene's export armature after building or importing one                                                                                                                         |
| `bind_mesh(obj, rig, weights)`                                                  | Add an Armature modifier and vertex groups from `{bone_name: {vertex_index: weight}}`                                                                                                   |
| `attach(obj, rig, joint, offset=None)`                                          | Bone-parent an object in its current world position. Pass a Blender bone-local matrix to place it at an explicit offset from the pivot                                                  |
| `new_action(rig, name, start=None, end=None)`                                   | Create and activate a named Action with an optional manual frame range                                                                                                                  |
| `pose(rig, joint, rotation=(0,0,0), position=(0,0,0), frame=None)`              | Set the joint's Blender-local XYZ Euler rotation in degrees and translation in studs. Pass `frame` to key it                                                                            |
| `key_pose(rig, joint, frame)`                                                   | Key the bone's current local translation, rotation and scale                                                                                                                            |
| `tween(rig, joint, start, end, rotation=(x,y,z), position=None, ease="smooth")` | Bake a shortest-path rotation and optional translation from the current local pose. Use integer frames and smooth, in, out or linear easing. Chain segments for turns past 180 degrees. |
| `marker(name, frame)`                                                           | Name a moment of the clip, such as a hit. The game listens with `track.GetMarkerReachedSignal(name)`                                                                                    |
| `mirror_pose(rig, original, mirrored, frame=None)`                              | Reflect a bone's pose offset across the armature's X=0 plane                                                                                                                            |
| `add_ik(rig, joint, target, chain_length=2, subtarget="", influence=1)`         | Add an IK constraint to a pose bone, targeting an object or its named subtarget bone                                                                                                    |
| `sample_pose(rig, preset, frame)`                                               | Evaluate a Blender frame and return the Roblox-root-relative part CFrames                                                                                                               |

Use the active armature Action to animate the skeleton, including keyed controls that drive constraints. Mark controller bones as non-deforming. For custom rigs, deform bones define the exported joints, and each joint's closest deform ancestor defines its export parent. Bones without one are attached to the export root. FBX and GLB can retain non-deforming ancestors needed to preserve the Blender skin hierarchy.
