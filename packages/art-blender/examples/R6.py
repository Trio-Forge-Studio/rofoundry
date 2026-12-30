if job["kind"] == "model":
    helmet = box("Visor", (1.0, 0.18, 0.28), (0, 0.63, 4.65),
                 mat=material("Visor enamel", (0.10, 0.62, 0.72), metallic=0.25), bevel=0.05)
    attach(helmet, rig, "Head")
else:
    new_action(rig, "R6 sidestep", start=1.25, end=37.5)
    for frame, amount in [(1.25, 0), (12, 1), (23, -0.5), (37.5, 0)]:
        pose(rig, "Torso", position=(0.24 * amount, -0.12 * abs(amount), 0.06 * amount),
             rotation=(12 * amount, -18 * amount, 8 * amount), frame=frame)
        pose(rig, "Left Arm", rotation=(34 * amount, 22 * amount, -42 * amount),
             position=(0.08 * amount, 0, 0.04 * amount), frame=frame)
        mirror_pose(rig, "Left Arm", "Right Arm", frame=frame)
        pose(rig, "Right Arm", rotation=(-21 * amount, 14 * amount, 24 * amount), frame=frame)
        pose(rig, "Head", rotation=(-13 * amount, 18 * amount, -5 * amount), frame=frame)
        pose(rig, "Left Leg", rotation=(16 * amount, -9 * amount, 8 * amount), frame=frame)
        pose(rig, "Right Leg", rotation=(-11 * amount, 8 * amount, -5 * amount), frame=frame)
