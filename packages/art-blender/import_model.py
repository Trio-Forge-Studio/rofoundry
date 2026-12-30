for obj in list(scene.objects):
    bpy.data.objects.remove(obj, do_unlink=True)

if (job_dir / "import.fbx").is_file():
    bpy.ops.import_scene.fbx(
        filepath=str(job_dir / "import.fbx"), use_anim=False, use_image_search=False,
        global_scale=100.0, primary_bone_axis="Z", secondary_bone_axis="X",
    )
else:
    bpy.ops.import_scene.gltf(filepath=str(job_dir / "import.glb"), bone_heuristic="BLENDER")

armatures = [obj for obj in scene.objects if obj.type == "ARMATURE"]
if len(armatures) == 1:
    use_rig(armatures[0])
