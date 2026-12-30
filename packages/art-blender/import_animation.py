# Resolve an imported glTF armature in Blender space before keying the preset.
before = set(scene.objects)
bpy.ops.import_scene.gltf(filepath=str(job_dir / "import.glb"), bone_heuristic="BLENDER")
imported = set(scene.objects) - before
armatures = [obj for obj in imported if obj.type == "ARMATURE" and obj.animation_data and obj.animation_data.action]
if len(armatures) != 1:
    raise ValueError("Expected one animated armature")
source = armatures[0]
if job["preset"] == "Custom":
    for obj in before:
        bpy.data.objects.remove(obj, do_unlink=True)
    use_rig(source)
else:
    start, end = source.animation_data.action.frame_range
    if end <= start or end - start > 3600:
        raise ValueError("Invalid animation length")
    action = new_action(rig, job["name"], start=start, end=end)
    bones = sorted((b for b in rig.pose.bones if b.name != ROOT and b.bone.use_deform),
                   key=lambda bone: len(bone.parent_recursive))
    steps = max(1, round(end-start))
    for index in range(steps+1):
        frame = start + (end-start)*index/steps
        scene.frame_set(int(frame), subframe=frame-int(frame))
        for bone in bones:
            original = source.pose.bones[bone.name]
            rest = source.matrix_world @ original.bone.matrix_local
            pose_frame = source.matrix_world @ original.matrix
            bone.rotation_mode = "QUATERNION"
            bone.matrix = rig.matrix_world.inverted() @ pose_frame @ rest.inverted() @ rig.matrix_world @ bone.bone.matrix_local
            bpy.context.view_layer.update()
            key_pose(rig, bone.name, frame)
    for obj in imported:
        bpy.data.objects.remove(obj, do_unlink=True)
    use_rig(rig)
