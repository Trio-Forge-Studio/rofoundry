if job["kind"] == "model":
    brass = material("Brass", (0.76, 0.47, 0.12), metallic=0.55)
    shield = box("Shield", (0.72, 0.18, 1.08), (-1.88, 0.66, 3.18), mat=brass, bevel=0.08)
    attach(shield, rig, "LeftLowerArm")
else:
    new_action(rig, "R15 planted strike", start=1, end=43)
    foot_target = bpy.data.objects.new("Planted right foot IK target", None)
    scene.collection.objects.link(foot_target)
    foot_target.location = rig.matrix_world @ rig.data.bones["RightFoot"].head_local
    foot_target.rotation_mode = "QUATERNION"
    foot_target.rotation_quaternion = (rig.matrix_world @ rig.data.bones["RightFoot"].matrix_local).to_quaternion()
    add_ik(rig, "RightLowerLeg", foot_target)
    plant = rig.pose.bones["RightFoot"].constraints.new("COPY_TRANSFORMS")
    plant.target = foot_target
    for frame, amount in [(1, 0), (12, -0.45), (24, 1), (43, 0)]:
        pose(rig, "LowerTorso", position=(0.13 * amount, -0.27 * abs(amount), 0.1 * amount), frame=frame)
        pose(rig, "UpperTorso", rotation=(10 * amount, -28 * amount, 7 * amount), frame=frame)
        pose(rig, "Head", rotation=(-8 * amount, 17 * amount, 2 * amount), frame=frame)
        pose(rig, "RightUpperArm", rotation=(42 * amount, 10 * amount, -37 * amount), frame=frame)
        pose(rig, "RightLowerArm", rotation=(36 * amount, 0, 3 * amount), frame=frame)
        pose(rig, "RightHand", rotation=(3 * amount, -6 * amount, 18 * amount), frame=frame)
        pose(rig, "LeftUpperArm", rotation=(-13 * amount, 7 * amount, 19 * amount), frame=frame)
