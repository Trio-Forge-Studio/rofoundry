if job["kind"] == "model":
    tip = box("Tail fin", (0.54, 0.12, 0.31), (0, 0, 1.91),
              mat=material("Copper", (0.72, 0.33, 0.12), metallic=0.5), bevel=0.05)
    attach(tip, rig, "Tip")
else:
    new_action(rig, "Custom tail sweep", start=1, end=31)
    for frame, amount in [(1, 0), (9, 1), (23, -1), (31, 0)]:
        pose(rig, "Body", rotation=(12 * amount, 7 * amount, 15 * amount), frame=frame)
        pose(rig, "Tip", rotation=(35 * amount, 12 * amount, -21 * amount), frame=frame)
