"""Blender-side SDK and exporters for a RoFoundry art job."""

import hashlib
import io
import json
import math
import random
import shutil
import struct
import sys
import tempfile
import traceback
from contextlib import contextmanager, redirect_stdout
from uuid import uuid4
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector


ROOT = "HumanoidRootPart"
RIG_OBJECT = "rofoundry_armature"
IDENTITY = Matrix.Identity(4)
TO_ROBLOX = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
TO_BLENDER = TO_ROBLOX.transposed()
R6_MOTOR = {
    "root": Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1))),
    "left": Matrix.Rotation(-math.pi / 2, 4, "Y"),
    "right": Matrix.Rotation(math.pi / 2, 4, "Y"),
}
R6 = (
    ("Torso", ROOT, (2, 2, 1), (0, 0, 0), (0, 0, 0), "root"),
    ("Head", "Torso", (1.25, 1.25, 1.25), (0, 1, 0), (0, -0.5, 0), "root"),
    ("Left Arm", "Torso", (1, 2, 1), (-1, 0.5, 0), (0.5, 0.5, 0), "left"),
    ("Right Arm", "Torso", (1, 2, 1), (1, 0.5, 0), (-0.5, 0.5, 0), "right"),
    ("Left Leg", "Torso", (1, 2, 1), (-1, -1, 0), (-0.5, 1, 0), "left"),
    ("Right Leg", "Torso", (1, 2, 1), (1, -1, 0), (0.5, 1, 0), "right"),
)
R15 = (
    ("LowerTorso", ROOT, (1.9914, 0.4007, 1.004), (0, -1, 0), (0, -0.2, 0)),
    ("UpperTorso", "LowerTorso", (1.9432, 1.698, 1.004), (0, 0.2, 0), (0, -0.849, 0)),
    ("Head", "UpperTorso", (1.159, 1.182, 1.1606), (0, 0.849, 0), (0, -0.5758, 0)),
    ("LeftUpperArm", "UpperTorso", (1.0011, 1.2416, 1.0019), (-0.9716, 0.5975, 0), (0.5005, 0.4189, 0)),
    ("LeftLowerArm", "LeftUpperArm", (1.0011, 1.1175, 1.0019), (0, -0.355, 0), (0, 0.2747, 0)),
    ("LeftHand", "LeftLowerArm", (0.9843, 0.3158, 1.0283), (0, -0.5322, 0), (0, 0.1316, 0)),
    ("RightUpperArm", "UpperTorso", (1.0011, 1.2416, 1.0019), (0.9716, 0.5975, 0), (-0.5005, 0.4189, 0)),
    ("RightLowerArm", "RightUpperArm", (1.0011, 1.1175, 1.0019), (0, -0.355, 0), (0, 0.2747, 0)),
    ("RightHand", "RightLowerArm", (0.9843, 0.3158, 1.0283), (0, -0.5322, 0), (0, 0.1316, 0)),
    ("LeftUpperLeg", "LowerTorso", (0.9928, 1.3629, 0.9727), (-0.5, -0.2, 0), (0, 0.4714, 0)),
    ("LeftLowerLeg", "LeftUpperLeg", (0.9928, 1.3007, 0.9728), (0, -0.4492, 0), (0, 0.4134, 0)),
    ("LeftFoot", "LeftLowerLeg", (1.0089, 0.312, 1.0011), (0, -0.5965, 0), (0, 0.106, 0)),
    ("RightUpperLeg", "LowerTorso", (0.9928, 1.3629, 0.9727), (0.5, -0.2, 0), (0, 0.4714, 0)),
    ("RightLowerLeg", "RightUpperLeg", (0.9928, 1.3007, 0.9728), (0, -0.4492, 0), (0, 0.4134, 0)),
    ("RightFoot", "RightLowerLeg", (1.0089, 0.312, 1.0011), (0, -0.5965, 0), (0, 0.106, 0)),
)
PRESETS = {"R6": (3, R6), "R15": (3.1925, R15)}
COMPONENTS = ("X", "Y", "Z", "R00", "R01", "R02", "R10", "R11", "R12", "R20", "R21", "R22")
SAMPLE_RATE = 60
PRIORITIES = {"Idle": 0, "Movement": 1, "Action": 2, "Action2": 3, "Action3": 4, "Action4": 5}
# Largest gap between a dropped key and Roblox's own interpolation, for each joint.
KEY_DEGREES = 0.05
KEY_STUDS = 0.001
# Open Cloud refuses larger files.
UPLOAD_LIMIT = 20_000_000


@dataclass
class Joint:
    parent: str
    rest: Matrix
    part: Matrix
    c0: Matrix
    c1: Matrix


def translation(vector):
    return Matrix.Translation(Vector(vector))


def roblox(matrix):
    return TO_ROBLOX @ matrix @ TO_BLENDER


def components(matrix):
    values = [*matrix.translation, *(matrix[row][col] for row in range(3) for col in range(3))]
    return [0.0 if abs(value) < 1e-8 else round(value, 9) for value in values]


def matrix_error(a, b):
    return max(abs(a[row][column] - b[row][column]) for row in range(4) for column in range(4))


def require_rigid(matrix, label):
    if not all(math.isfinite(value) for row in matrix for value in row):
        raise ValueError(f"{label} contains a nonfinite transform")
    location, rotation, _ = matrix.decompose()
    rigid = translation(location) @ rotation.to_matrix().to_4x4()
    if matrix_error(matrix, rigid) > 0.0001:
        raise ValueError(f"{label} contains scale, shear or reflection; Roblox CFrames require rigid transforms")


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def set_frame(scene, frame):
    integer = math.floor(frame)
    scene.frame_set(integer, subframe=frame - integer)


def material(name, color, *, metallic=0.0, roughness=0.55):
    mat = bpy.data.materials.new(name)
    rgba = (*color, 1.0) if len(color) == 3 else tuple(color)
    mat.diffuse_color = rgba
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat


def box(name, size, location=(0, 0, 0), *, mat=None, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.name = name
    for vertex in obj.data.vertices:
        vertex.co = Vector(vertex.co[i] * size[i] for i in range(3))
    if mat is not None:
        obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("Bevel", "BEVEL")
        modifier.width = bevel
        modifier.segments = 3
    return obj


def use_rig(rig):
    if rig.type != "ARMATURE" or rig.name not in bpy.context.scene.objects:
        raise ValueError("use_rig requires an armature object in the active scene")
    bpy.context.scene[RIG_OBJECT] = rig.name
    activate(rig)
    return rig


def find_rig(scene):
    named = scene.objects.get(scene.get(RIG_OBJECT, ""))
    if named is not None and named.type == "ARMATURE":
        return named
    rigs = [obj for obj in scene.objects if obj.type == "ARMATURE"]
    if len(rigs) > 1:
        raise ValueError("Multiple armatures in scene; call use_rig to choose the export armature")
    return next(iter(rigs), None)


def create_rig(name, bones):
    """Create an armature from (name, parent, head, tail) entries in Blender coordinates."""
    data = bpy.data.armatures.new(name)
    rig = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(rig)
    use_rig(rig)
    rig.show_in_front = True
    bpy.ops.object.mode_set(mode="EDIT")
    try:
        for bone_name, parent, head, tail in bones:
            if bone_name in data.edit_bones or Vector(head) == Vector(tail):
                raise ValueError(f"Duplicate or zero-length bone: {bone_name}")
            bone = data.edit_bones.new(bone_name)
            bone.head, bone.tail = head, tail
            if parent:
                bone.parent = data.edit_bones[parent]
    finally:
        bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def bind_mesh(obj, rig, weights):
    """Bind a mesh using {bone_name: {vertex_index: weight}}."""
    if obj.type != "MESH":
        raise ValueError("bind_mesh requires a mesh object")
    bpy.context.view_layer.update()
    world = obj.matrix_world.copy()
    obj.parent = rig
    obj.matrix_world = world
    for name, entries in weights.items():
        if name not in rig.data.bones:
            raise ValueError(f"Cannot bind to missing bone {name}")
        group = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
        for index, weight in entries.items():
            group.add([index], weight, "REPLACE")
    modifier = obj.modifiers.new("Skin", "ARMATURE")
    modifier.object = rig
    return obj


def attach(obj, rig, joint, *, offset=None):
    """Parent an object to a bone; an optional rigid Blender-space offset is relative to the bone pivot."""
    bpy.context.view_layer.update()
    world = obj.matrix_world.copy()
    bone = rig.pose.bones[joint]
    obj.parent = rig
    obj.parent_type = "BONE"
    obj.parent_bone = joint
    obj.matrix_parent_inverse = IDENTITY
    bpy.context.view_layer.update()
    obj.matrix_world = world if offset is None else rig.matrix_world @ bone.matrix @ offset
    return obj


def new_action(rig, name, *, start=None, end=None):
    if (start is None) != (end is None) or (start is not None and not start < end):
        raise ValueError("Pass both start and end, with end greater than start")
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    animation = rig.animation_data_create()
    animation.action = action
    animation.action_slot = action.slots.new(id_type="OBJECT", name=rig.name)
    animation.use_nla = False
    if start is not None:
        action.use_frame_range = True
        action.frame_start = start
        action.frame_end = end
        scene = bpy.context.scene
        scene.frame_start = math.floor(start)
        scene.frame_end = math.ceil(end)
    return action


def key_pose(rig, joint, frame):
    bone = rig.pose.bones[joint]
    rotation_path = {
        "QUATERNION": "rotation_quaternion",
        "AXIS_ANGLE": "rotation_axis_angle",
    }.get(bone.rotation_mode, "rotation_euler")
    for field in ("location", rotation_path, "scale"):
        bone.keyframe_insert(field, frame=frame, group=joint)
    return bone


def pose(rig, joint, *, rotation=(0, 0, 0), position=(0, 0, 0), frame=None):
    """Set a bone-local Blender XYZ Euler rotation in degrees and translation in studs."""
    bone = rig.pose.bones[joint]
    bone.rotation_mode = "QUATERNION"
    bone.rotation_quaternion = Euler(tuple(math.radians(axis) for axis in rotation), "XYZ").to_quaternion()
    bone.location = position
    return bone if frame is None else key_pose(rig, joint, frame)


def tween(rig, joint, start, end, *, rotation, position=None, ease="smooth"):
    """Key a pose transition from the current local pose, including both endpoints."""
    if not isinstance(start, int) or not isinstance(end, int) or not 0 < end - start <= 10000:
        raise ValueError("tween requires increasing integer frames, at most 10000 apart")
    if ease not in ("smooth", "linear", "in", "out"):
        raise ValueError("Choose smooth, linear, in or out easing")
    bone = rig.pose.bones[joint]
    initial = bone.matrix_basis.to_quaternion()
    target = Euler(tuple(math.radians(axis) for axis in rotation), "XYZ").to_quaternion()
    origin = bone.location.copy()
    offset = origin if position is None else Vector(position)
    bone.rotation_mode = "QUATERNION"
    for frame in range(start, end + 1):
        t = (frame - start) / (end - start)
        if ease == "smooth":
            t = t * t * (3 - 2 * t)
        elif ease == "in":
            t *= t
        elif ease == "out":
            t *= 2 - t
        bone.rotation_quaternion = initial.slerp(target, t)
        bone.location = origin.lerp(offset, t)
        key_pose(rig, joint, frame)
    return bone


def marker(name, frame):
    """Name a moment of the clip. The game receives it with GetMarkerReachedSignal(name)."""
    if not isinstance(name, str) or not 1 <= len(name) <= 64:
        raise ValueError("A marker needs a name of 1 to 64 characters")
    scene = bpy.context.scene
    known = scene.timeline_markers.get(name)
    if known is not None:
        scene.timeline_markers.remove(known)
    # Blender keeps whole marker frames.
    return scene.timeline_markers.new(name, frame=round(frame))


def mirror_pose(rig, original, mirrored, *, frame=None):
    """Reflect a bone's pose offset across the armature's X=0 plane."""
    source, target = rig.pose.bones[original], rig.pose.bones[mirrored]
    reflect = Matrix.Diagonal((-1, 1, 1, 1))
    source_axes = source.bone.matrix_local.to_3x3().to_4x4()
    target_axes = target.bone.matrix_local.to_3x3().to_4x4()
    change = target_axes.inverted() @ reflect @ source_axes
    target.rotation_mode = "QUATERNION"
    target.matrix_basis = change @ source.matrix_basis @ change.inverted()
    return target if frame is None else key_pose(rig, mirrored, frame)


def add_ik(rig, joint, target, *, chain_length=2, subtarget="", influence=1.0):
    constraint = rig.pose.bones[joint].constraints.new("IK")
    constraint.target = target
    constraint.subtarget = subtarget
    constraint.chain_count = chain_length
    constraint.influence = influence
    return constraint


def avatar_spec(preset):
    height, definitions = PRESETS[preset]
    root = Vector((0, height, 0))
    centers = {ROOT: root}
    specs = {}
    for name, parent, size, parent_pivot, child_pivot, *motor in definitions:
        pivot = centers[parent] + Vector(parent_pivot)
        center = pivot - Vector(child_pivot)
        centers[name] = center
        axes = R6_MOTOR[motor[0]] if motor else IDENTITY
        joint = Joint(
            parent,
            translation(TO_BLENDER @ pivot),
            translation(TO_BLENDER @ center),
            translation(parent_pivot) @ axes,
            translation(child_pivot) @ axes,
        )
        specs[name] = (joint, tuple(abs(value) for value in TO_BLENDER @ Vector(size)))
    for name in specs:
        joint, _ = specs[name]
        direction = avatar_tail(name, specs) - joint.rest.translation
        axes = Vector((0, 1, 0)).rotation_difference(direction.normalized()).to_matrix().to_4x4()
        joint.rest = joint.rest @ axes
    return translation(TO_BLENDER @ root), specs


def avatar_tail(name, specs):
    joint, size = specs[name]
    head = joint.rest.translation
    along = {
        "LowerTorso": "UpperTorso", "UpperTorso": "Head",
        "LeftUpperArm": "LeftLowerArm", "LeftLowerArm": "LeftHand",
        "RightUpperArm": "RightLowerArm", "RightLowerArm": "RightHand",
        "LeftUpperLeg": "LeftLowerLeg", "LeftLowerLeg": "LeftFoot",
        "RightUpperLeg": "RightLowerLeg", "RightLowerLeg": "RightFoot",
    }.get(name)
    if along:
        return specs[along][0].rest.translation
    if name.endswith("Foot"):
        return head + Vector((0, size[1] * 0.65, 0))
    sign = 1 if name in {"Head", "Torso"} else -1
    return head + Vector((0, 0, sign * max(0.25, size[2] * 0.6)))


def build_avatar(preset):
    root, specs = avatar_spec(preset)
    bones = [(ROOT, None, root.translation, root.translation + Vector((0, 0.65, 0)))]
    for name, (joint, _) in specs.items():
        pivot = joint.rest.translation
        bones.append((name, joint.parent, pivot, avatar_tail(name, specs)))
    rig = create_rig(preset, bones)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (joint, _) in specs.items():
        rig.data.edit_bones[name].align_roll(joint.rest.to_3x3().col[2])
    bpy.ops.object.mode_set(mode="OBJECT")
    colors = {
        "Head": material("Head", (0.9, 0.65, 0.31)),
        "Torso": material("Torso", (0.19, 0.30, 0.44)),
        "Left": material("Left", (0.17, 0.45, 0.83)),
        "Right": material("Right", (0.91, 0.33, 0.14)),
    }
    for name, (joint, size) in specs.items():
        palette = next(label for label in colors if label in name)
        obj = box(name + " Mesh", size, joint.part.translation, mat=colors[palette], bevel=0.035)
        bind_mesh(obj, rig, {name: dict.fromkeys(range(len(obj.data.vertices)), 1.0)})
    use_rig(rig)
    return rig


def build_custom():
    rig = create_rig("Custom", [
        (ROOT, None, (0, 0, 0), (0, 0.5, 0)),
        ("Body", ROOT, (0, 0, 0), (0, 0, 1)),
        ("Tip", "Body", (0, 0, 1), (0, 0, 2)),
    ])
    vertices = []
    for z in [0.0, 0.5, 1.0, 1.5, 2.0]:
        radius = 0.35 - z * 0.09
        vertices.extend((x * radius, y * radius, z) for x, y in [(-1, -1), (1, -1), (1, 1), (-1, 1)])
    faces = [(3, 2, 1, 0), (16, 17, 18, 19)]
    for ring in range(4):
        for side in range(4):
            low, next_low = 4 * ring + side, 4 * ring + (side + 1) % 4
            faces.append((low, next_low, next_low + 4, low + 4))
    mesh = bpy.data.meshes.new("Tail")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Tail", mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(material("Jade", (0.08, 0.59, 0.38)))
    tip = {index: min(1.0, max(0.0, z - 0.5)) for index, (_, _, z) in enumerate(vertices)}
    bind_mesh(obj, rig, {"Tip": tip, "Body": {index: 1 - weight for index, weight in tip.items()}})
    return rig


def new_scene(job):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    scene.unit_settings.system = "NONE"
    scene.unit_settings.scale_length = 1.0
    preset = job["preset"]
    if preset in PRESETS:
        build_avatar(preset)
    elif preset == "Custom":
        build_custom()


def export_parent(bone):
    parent = bone.parent
    while parent is not None and not parent.use_deform and parent.name != ROOT:
        parent = parent.parent
    return parent.name if parent is not None else ROOT


def inspect_rig(rig, preset):
    if preset == "Static":
        if rig is not None:
            raise ValueError("The Static preset requires a scene without an armature")
        return "Static", IDENTITY, {}
    if rig is None:
        raise ValueError(f"The {preset} preset requires an export armature")
    require_rigid(rig.matrix_world, f"Armature {rig.name}")
    bones = rig.data.bones
    root = bones.get(ROOT)
    if root is not None and root.parent is not None:
        raise ValueError(f"{ROOT} must be a root bone")
    root_frame = root.matrix_local.copy() if root else IDENTITY
    joints = {}
    for bone in bones:
        if bone.name == ROOT or not bone.use_deform:
            continue
        parent = export_parent(bone)
        parent_frame = bones[parent].matrix_local if parent != ROOT else root_frame
        rest = bone.matrix_local.copy()
        joints[bone.name] = Joint(parent, rest, rest, roblox(parent_frame.inverted() @ rest), IDENTITY)
    if not joints:
        raise ValueError(f"Armature {rig.name} has no deform joints")
    if preset in PRESETS:
        expected_root, specs = avatar_spec(preset)
        if root is None or matrix_error(root_frame, expected_root) > 0.00005:
            raise ValueError(f"{preset} {ROOT} is missing or its rest frame changed")
        for name, (expected, _) in specs.items():
            actual = joints.get(name)
            if actual is None:
                raise ValueError(f"{preset} joint is missing: {name}")
            if actual.parent != expected.parent:
                raise ValueError(f"{preset} joint {name} has parent {actual.parent}; expected {expected.parent}")
            if matrix_error(actual.rest, expected.rest) > 0.00005:
                raise ValueError(f"{preset} joint {name} rest frame changed")
        if extras := sorted(joints.keys() - specs.keys()):
            raise ValueError(f"{preset} has unexpected deform joints: {', '.join(extras)}")
        return preset, root_frame, {name: expected for name, (expected, _) in specs.items()}
    schema = {
        "axes": "blender-x-right-z-up-y-forward/roblox-x-right-y-up-minus-z-forward",
        "root": components(roblox(root_frame)),
        "explicitRoot": root is not None,
        "joints": [(name, joint.parent, components(roblox(joint.rest))) for name, joint in sorted(joints.items())],
    }
    signature = hashlib.sha256(json.dumps(schema, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
    return f"Custom:{signature}", root_frame, joints


def same_rig(source, target):
    source_id, source_root, source_joints = source
    target_id, target_root, target_joints = target
    if matrix_error(source_root, target_root) > 0.00005:
        raise ValueError(f"Preview model has a different {ROOT} rest frame")
    for name, joint in source_joints.items():
        other = target_joints.get(name)
        if other is None:
            raise ValueError(f"Preview model is missing joint {name}")
        if joint.parent != other.parent:
            raise ValueError(f"Preview model joint {name} has parent {other.parent}; expected {joint.parent}")
        if matrix_error(joint.rest, other.rest) > 0.00005:
            raise ValueError(f"Preview model joint {name} has a different rest frame")
    if extras := sorted(target_joints.keys() - source_joints.keys()):
        raise ValueError(f"Preview model has unexpected joints: {', '.join(extras)}")
    if source_id != target_id:
        raise ValueError("Preview model has a different skeleton signature")


def sample_pose(rig, preset, frame):
    """Evaluate one frame and return Roblox part CFrame components relative to the root."""
    _, root, joints = inspect_rig(rig, preset)
    matrices = evaluate(bpy.context.scene, rig, root, joints, frame)
    return part_components(root, joints, matrices)


def evaluate(scene, rig, root, joints, frame):
    set_frame(scene, frame)
    evaluated = rig.evaluated_get(bpy.context.evaluated_depsgraph_get())
    if anchor := evaluated.pose.bones.get(ROOT):
        if matrix_error(anchor.matrix, root) > 0.0001:
            raise ValueError(f"{ROOT} moved at frame {frame:.4f}; animate its children to move relative to the root")
    matrices = {}
    for name in joints:
        matrix = evaluated.pose.bones[name].matrix.copy()
        require_rigid(matrix, f"{name} at frame {frame:.4f}")
        matrices[name] = matrix
    return matrices


def part_components(root, joints, matrices):
    inverse = root.inverted()
    return {name: components(roblox(inverse @ matrices[name] @ joint.rest.inverted() @ joint.part))
            for name, joint in joints.items()}


def sample_action(scene, rig, root, joints, action):
    start, end = action.frame_range
    fps = scene.render.fps / scene.render.fps_base
    duration = (end - start) / fps
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError("The active Action needs a positive frame range; use new_action(start=..., end=...)")
    if duration > 3600 or len(joints) > 512:
        raise ValueError("An animation can span at most one hour and 512 joints")
    count = max(1, math.ceil(duration * SAMPLE_RATE - 1e-6))
    if (count + 1) * len(joints) > 100000:
        raise ValueError(f"{count + 1} samples of {len(joints)} joints exceed the limit of 100000 sampled poses. Shorten this clip or split it.")
    samples = []
    for index in range(count + 1):
        fraction = index / count
        frame = end if index == count else start + fraction * (end - start)
        samples.append((duration * fraction, evaluate(scene, rig, root, joints, frame)))
    return duration, samples


def motion_report(samples, joints, loop):
    """Report the largest root-relative part changes, including inherited motion."""
    offsets = {name: joint.rest.inverted() @ joint.part for name, joint in joints.items()}
    report = {"samples": len(samples)}
    def compare(key, before, after):
        time, matrices = after
        for name, offset in offsets.items():
            a, b = before[1][name] @ offset, matrices[name] @ offset
            rotation = a.to_quaternion().rotation_difference(b.to_quaternion())
            degrees = math.degrees(rotation.angle)
            for unit, value in (("Degrees", min(degrees, 360 - degrees)),
                                ("Studs", (b.translation - a.translation).length)):
                metric = key + unit
                if metric not in report or report[metric]["value"] < value:
                    report[metric] = {"joint": name, "at": time, "value": value}
    for previous, current in zip(samples, samples[1:]):
        compare("step", previous, current)
    if loop:
        compare("seam", samples[-1], samples[0])
    return report


def key_indices(times, positions, rotations):
    """Drop samples that linear interpolation between the remaining ones reproduces."""
    kept = {0, len(times) - 1}
    spans = [(0, len(times) - 1)]
    while spans:
        start, end = spans.pop()
        if end - start < 2:
            continue
        inner = slice(start + 1, end)
        t = ((times[inner] - times[start]) / (times[end] - times[start]))[:, None]
        moved = np.linalg.norm(positions[inner] - (positions[start] + t * (positions[end] - positions[start])), axis=1)
        a, b = rotations[start], rotations[end]
        cosine = float(a @ b)
        if cosine < 0:
            b, cosine = -b, -cosine
        angle = math.acos(min(1.0, cosine))
        if angle < 1e-5:
            turned = a + t * (b - a)
        else:
            turned = (np.sin((1 - t) * angle) * a + np.sin(t * angle) * b) / math.sin(angle)
        turned /= np.linalg.norm(turned, axis=1)[:, None]
        # The chord stays accurate for tiny angles, unlike the arc cosine of a dot product.
        actual = rotations[inner]
        chord = np.minimum(np.linalg.norm(actual - turned, axis=1), np.linalg.norm(actual + turned, axis=1))
        degrees = np.degrees(4 * np.arcsin(np.clip(chord / 2, 0, 1)))
        error = np.maximum(moved / KEY_STUDS, degrees / KEY_DEGREES)
        worst = int(np.argmax(error))
        if error[worst] <= 1:
            continue
        middle = start + 1 + worst
        kept.add(middle)
        spans.extend(((start, middle), (middle, end)))
    return kept


def clip_markers(scene, action, duration):
    start, end = action.frame_range
    markers = [
        {"name": item.name, "at": duration * (item.frame - start) / (end - start)}
        for item in scene.timeline_markers if start <= item.frame <= end
    ]
    if len(markers) > 64:
        raise ValueError("A clip can have at most 64 markers")
    return sorted(markers, key=lambda item: (item["at"], item["name"]))


def write_sequence(path, job, root, joints, samples, markers):
    document = ET.Element("roblox", version="4")
    next_ref = 0

    def item(parent, kind, props):
        nonlocal next_ref
        node = ET.SubElement(parent, "Item", {"class": kind, "referent": f"RBX{next_ref}"})
        next_ref += 1
        properties = ET.SubElement(node, "Properties")
        for tag, name, value in props:
            ET.SubElement(properties, tag, name=name).text = str(value)
        return node, properties

    sequence, _ = item(document, "KeyframeSequence", [
        ("string", "Name", job["name"]),
        ("bool", "Loop", str(job["loop"]).lower()),
        ("token", "Priority", PRIORITIES[job.get("priority", "Action")]),
    ])
    children = {}
    for name, joint in joints.items():
        children.setdefault(joint.parent, []).append(name)

    def add_pose(parent, name, motor, keyed=True):
        # A pose without its own key only holds the poses below it. Weight 0 tells Roblox to skip it.
        node, props = item(parent, "Pose", [
            ("string", "Name", name), ("token", "EasingStyle", 0), *([] if keyed else [("float", "Weight", 0)]),
        ])
        cframe = ET.SubElement(props, "CoordinateFrame", name="CFrame")
        for tag, value in zip(COMPONENTS, (*motor.translation, *(motor[row][col] for row in range(3) for col in range(3)))):
            ET.SubElement(cframe, tag).text = f"{0.0 if abs(value) < 5e-7 else value:.6g}"
        return node

    parent_inverse = {name: joint.c0.inverted() for name, joint in joints.items()}
    part_offset = {name: joint.rest.inverted() @ joint.part for name, joint in joints.items()}
    motors = {name: [] for name in joints}
    for _, matrices in samples:
        parts = {ROOT: roblox(root)}
        parts.update({name: roblox(matrix @ part_offset[name]) for name, matrix in matrices.items()})
        for name, joint in joints.items():
            motors[name].append(parent_inverse[name] @ parts[joint.parent].inverted() @ parts[name] @ joint.c1)
    times = np.array([time for time, _ in samples])
    keys = {}
    for name, frames in motors.items():
        rotations = np.array([matrix.to_quaternion().normalized() for matrix in frames])
        keys[name] = key_indices(times, np.array([matrix.translation for matrix in frames]), rotations)
    named = {}
    for entry in markers:
        named.setdefault(int(np.argmin(np.abs(times - entry["at"]))), []).append(entry["name"])

    keyframes = sorted(set(named).union(*keys.values()))
    for index in keyframes:
        frame, _ = item(sequence, "Keyframe", [("float", "Time", samples[index][0])])
        for name in named.get(index, ()):
            item(frame, "KeyframeMarker", [("string", "Name", name), ("string", "Value", "")])

        def needed(name):
            return index in keys[name] or any(needed(child) for child in children.get(name, ()))

        def branch(parent_node, parent_name):
            for name in children.get(parent_name, ()):
                if needed(name):
                    branch(add_pose(parent_node, name, motors[name][index], index in keys[name]), name)

        branch(add_pose(frame, ROOT, IDENTITY), ROOT)
    ET.ElementTree(document).write(path, encoding="utf-8", xml_declaration=True)
    size = path.stat().st_size
    if size > UPLOAD_LIMIT:
        raise ValueError(f"The clip takes {size / 1e6:.1f} MB and Roblox accepts 20 MB. Shorten it or animate fewer joints.")
    return len(keyframes)


def bake_preview(scene, rig, name, duration, samples):
    placement = rig.matrix_world.copy()
    for obj in scene.objects:
        if obj != rig and obj.animation_data is not None:
            obj.animation_data.action = None
            obj.animation_data.use_nla = False
        keys = obj.data.shape_keys if obj.type == "MESH" else None
        if keys is not None and keys.animation_data is not None:
            keys.animation_data.action = None
            keys.animation_data.use_nla = False
    rig.animation_data_clear()
    rig.constraints.clear()
    rig.matrix_world = placement
    rig.data.pose_position = "POSE"
    bones = sorted(rig.pose.bones, key=lambda bone: len(bone.parent_recursive))
    for bone in bones:
        for constraint in list(bone.constraints):
            bone.constraints.remove(constraint)
        bone.rotation_mode = "QUATERNION"
        bone.matrix_basis = IDENTITY

    end = len(samples) - 1
    action = new_action(rig, name, start=0, end=end)
    # Blender 5.3's glTF exporter divides sample frames by fps * fps_base.
    # These are disposable scene settings. Source sampling uses Blender playback time.
    scene.render.fps = SAMPLE_RATE
    scene.render.fps_base = end / (duration * SAMPLE_RATE)
    quaternions = {}
    for frame, (_, desired) in enumerate(samples):
        solved = {}
        for bone in bones:
            data = bone.bone
            parent = bone.parent
            parent_args = {}
            if parent:
                parent_args.update(parent_matrix=solved[parent.name], parent_matrix_local=parent.bone.matrix_local)
            if bone.name not in desired:
                solved[bone.name] = data.convert_local_to_pose(IDENTITY, data.matrix_local, **parent_args)
                continue
            solved[bone.name] = desired[bone.name]
            basis = data.convert_local_to_pose(solved[bone.name], data.matrix_local, invert=True, **parent_args)
            location, quaternion, scale = basis.decompose()
            if previous := quaternions.get(bone.name):
                quaternion.make_compatible(previous)
            quaternions[bone.name] = quaternion.copy()
            bone.location, bone.rotation_quaternion, bone.scale = location, quaternion, scale
            key_pose(rig, bone.name, frame)
    slot = rig.animation_data.action_slot
    for curve in action.layers[0].strips[0].channelbag(slot).fcurves:
        for key in curve.keyframe_points:
            key.interpolation = "LINEAR"
    scene.frame_set(0)


def pack_textures():
    for image in bpy.data.images:
        if image.users == 0 or image.source != "FILE" or image.packed_file:
            continue
        filepath = bpy.path.abspath(image.filepath, library=image.library)
        if not Path(filepath).is_file():
            raise ValueError(f"Image {image.name} is missing: {image.filepath}")
    bpy.ops.file.pack_all()


GEOMETRY = {"MESH", "CURVE", "SURFACE", "FONT", "META"}


def geometry_objects():
    view_layer = bpy.context.view_layer
    return [obj for obj in view_layer.objects if obj.type in GEOMETRY
            and obj.visible_get(view_layer=view_layer) and not obj.hide_render]


def select_export_objects(rig):
    geometry = geometry_objects()
    if not geometry:
        raise ValueError("The scene needs at least one visible mesh")
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in geometry:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        try:
            triangles = len(mesh.loop_triangles)
            if not 1 <= triangles <= 20000:
                raise ValueError(f"{obj.name} has {triangles} triangles. Each mesh needs 1 to 20000.")
        finally:
            evaluated.to_mesh_clear()
    bpy.ops.object.select_all(action="DESELECT")
    for obj in geometry:
        obj.select_set(True)
        parent = obj.parent
        while parent is not None:
            if parent.type in {"EMPTY", "ARMATURE"}:
                parent.select_set(True)
            parent = parent.parent
    if rig is not None:
        rig.select_set(True)
    return geometry


@contextmanager
def texture_scratch(directory):
    if sys.platform != "win32":
        yield
        return

    # Python's Windows mode 0700 removes the inherited AppContainer access rule.
    # Give glTF's image encoder a fresh folder inheriting the isolated job ACL.
    @contextmanager
    def scratch():
        path = directory / uuid4().hex
        path.mkdir()
        try:
            yield str(path)
        finally:
            shutil.rmtree(path)

    original = tempfile.TemporaryDirectory
    try:
        tempfile.TemporaryDirectory = scratch
        yield
    finally:
        tempfile.TemporaryDirectory = original


@contextmanager
def png_images():
    """Embed PNG images of at most 1024 pixels, so that the hub can read them for Studio."""
    originals = []
    for image in [image for image in bpy.data.images if image.users and image.type == "IMAGE" and image.has_data]:
        largest = max(image.size)
        if image.file_format == "PNG" and largest <= 1024:
            continue
        copy = image.copy()
        if largest > 1024:
            copy.scale(max(1, image.size[0] * 1024 // largest), max(1, image.size[1] * 1024 // largest))
        copy.file_format = "PNG"
        image.user_remap(copy)
        originals.append((image, copy))
    try:
        yield
    finally:
        for image, copy in originals:
            copy.user_remap(image)
            bpy.data.images.remove(copy)


def export_glb(path, animated):
    result = bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_animations=animated,
        export_animation_mode="ACTIVE_ACTIONS",
        export_force_sampling=True,
        export_optimize_animation_size=False,
        export_def_bones=True,
        export_rest_position_armature=True,
        export_frame_range=False,
    )
    if "FINISHED" not in result or not path.is_file():
        raise RuntimeError("Blender did not produce the GLB preview")


def label_preview(path, job, signature):
    # Store only the public interchange contract. Scene custom properties can be private.
    glb = path.read_bytes()
    end = 20 + struct.unpack_from("<I", glb, 12)[0]
    document = json.loads(glb[20:end])
    document["asset"]["extras"] = {"rofoundry": {
        "version": 1, "preset": job["preset"], "rig": signature, "loop": job["loop"],
    }}
    payload = json.dumps(document, separators=(",", ":"), allow_nan=False).encode()
    payload += b" " * (-len(payload) % 4)
    header = glb[:8] + struct.pack("<II", 20 + len(payload) + len(glb) - end, len(payload))
    path.write_bytes(header + b"JSON" + payload + glb[end:])


def base_color(socket, depth=0):
    """Reduce a Base Color input to what Roblox keeps: a flat color, a color attribute and an image."""
    flat = np.array(tuple(socket.default_value)[:3])
    if not socket.is_linked:
        return flat, None, None, True
    node = socket.links[0].from_node
    white = np.ones(3)
    if node.type == "TEX_IMAGE" and node.image is not None:
        return white, None, node.image, True
    if node.type in ("VERTEX_COLOR", "ATTRIBUTE"):
        return white, node.layer_name if node.type == "VERTEX_COLOR" else node.attribute_name, None, True
    if node.type == "RGB":
        return np.array(tuple(node.outputs[0].default_value)[:3]), None, None, True
    if node.type == "REROUTE" and depth < 16:
        return base_color(node.inputs[0], depth + 1)
    if node.type in ("MIX", "MIX_RGB") and node.blend_type == "MULTIPLY" and depth < 16:
        inputs = [item for item in node.inputs if item.enabled and item.type == "RGBA"]
        factor = next(item for item in node.inputs if item.enabled and item.type == "VALUE")
        if len(inputs) == 2 and not factor.is_linked and factor.default_value == 1:
            (a, first, image, known), (b, second, other, valid) = (base_color(item, depth + 1) for item in inputs)
            if known and valid and not (first and second) and not (image and other):
                return a * b, first or second, image or other, True
    return flat, None, None, False


def surface(mat):
    """Return a material's color, color attribute, image, and whether Roblox can keep them."""
    shader = mat.node_tree and mat.node_tree.nodes.get("Principled BSDF")
    if not shader:
        return np.array(tuple(mat.diffuse_color)[:3]), None, None, mat.node_tree is None
    return base_color(shader.inputs["Base Color"])


def material_warnings(materials):
    warnings, metallic, glowing, clear = [], [], [], []
    for mat in materials:
        if not surface(mat)[3]:
            warnings.append(f"{mat.name}: Roblox drops this node setup. Bake its Base Color to an image or a color attribute.")
        shader = mat.node_tree and mat.node_tree.nodes.get("Principled BSDF")
        if not shader:
            continue
        def used(name, limit):
            socket = shader.inputs[name]
            return socket.is_linked or socket.default_value > limit
        if used("Metallic", 0.3):
            metallic.append(mat.name)
        if used("Emission Strength", 0) and (
            shader.inputs["Emission Color"].is_linked or max(tuple(shader.inputs["Emission Color"].default_value)[:3]) > 0
        ):
            glowing.append(mat.name)
        if shader.inputs["Alpha"].is_linked or shader.inputs["Alpha"].default_value < 1:
            clear.append(mat.name)
    for names, lost, instead in (
        (metallic, "metal", "Set MeshPart.Material in the game"),
        (glowing, "glow", "Set MeshPart.Material to Neon in the game"),
        (clear, "transparency", "Set MeshPart.Transparency in the game"),
    ):
        if names:
            warnings.append(f"Roblox drops the {lost} of {', '.join(sorted(names)[:8])}. Put these faces in their own object. {instead}.")
    return warnings


def flatten_colors(objects):
    """Bake each face's material color into one color attribute. Open Cloud ignores untextured FBX materials."""
    for obj in objects:
        mesh = obj.data
        if mesh.users > 1:
            mesh = obj.data = mesh.copy()
        corners = len(mesh.loops)
        if not corners:
            continue
        slots = [surface(slot.material) if slot.material else None for slot in obj.material_slots] or [None]
        sources = {}

        def attribute(name):
            if name not in sources:
                source = mesh.color_attributes.get(name) if name else mesh.color_attributes.active_color
                if source is None:
                    sources[name] = np.ones((corners, 3))
                else:
                    values = np.empty(len(source.data) * 4, dtype=np.float32)
                    source.data.foreach_get("color", values)
                    values = values.reshape(-1, 4)[:, :3]
                    if source.domain == "POINT":
                        vertices = np.empty(corners, dtype=np.int32)
                        mesh.loops.foreach_get("vertex_index", vertices)
                        values = values[vertices]
                    sources[name] = values
            return sources[name]

        faces = np.empty(len(mesh.polygons), dtype=np.int32)
        mesh.polygons.foreach_get("material_index", faces)
        totals = np.empty(len(mesh.polygons), dtype=np.int32)
        mesh.polygons.foreach_get("loop_total", totals)
        starts = np.empty(len(mesh.polygons), dtype=np.int32)
        mesh.polygons.foreach_get("loop_start", starts)
        order = np.argsort(starts)
        slot_of = np.repeat(np.minimum(faces, len(slots) - 1)[order], totals[order])
        colors = np.ones((corners, 4), dtype=np.float32)
        for index, slot in enumerate(slots):
            here = slot_of == index
            if not here.any():
                continue
            if slot is None:
                colors[here, :3] = attribute(None)[here]
                continue
            flat, name, _, _ = slot
            colors[here, :3] = flat * attribute(name)[here] if name is not None else flat
        for layer in list(mesh.color_attributes):
            mesh.color_attributes.remove(layer)
        layer = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        layer.data.foreach_set("color", np.clip(colors, 0, 1).ravel())
        mesh.color_attributes.active_color = layer
        mesh.color_attributes.render_color_index = mesh.color_attributes.active_color_index
        if len(obj.material_slots) > 1 and not any(slot and slot[2] for slot in slots):
            # One material keeps the object in one MeshPart. Its colors are in the attribute now.
            first = next((slot.material for slot in obj.material_slots if slot.material), None)
            mesh.materials.clear()
            mesh.materials.append(first)
            mesh.polygons.foreach_set("material_index", np.zeros(len(mesh.polygons), dtype=np.int32))


def export_meshes():
    """Turn the selected curves, texts and metaballs into meshes, and bake every color, in the export copy."""
    selected = [obj for obj in bpy.context.selected_objects if obj.type in GEOMETRY and obj.type != "MESH"]
    chosen = list(bpy.context.selected_objects)
    if selected:
        bpy.ops.object.select_all(action="DESELECT")
        for obj in selected:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = selected[0]
        bpy.ops.object.convert(target="MESH")
        for obj in chosen:
            if obj.name in bpy.context.view_layer.objects:
                obj.select_set(True)
    meshes = [obj for obj in bpy.context.selected_objects if obj.type == "MESH"]
    flatten_colors(meshes)
    return meshes


def world_points(obj, depsgraph):
    evaluated = obj.evaluated_get(depsgraph)
    mesh = evaluated.to_mesh()
    try:
        points = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        mesh.vertices.foreach_get("co", points)
        matrix = np.array(evaluated.matrix_world)
        return points.reshape(-1, 3) @ matrix[:3, :3].T + matrix[:3, 3]
    finally:
        evaluated.to_mesh_clear()


def faces_inward(mesh, matrix):
    """Report a closed mesh whose faces point inside. Roblox would show only its far side."""
    edges = np.zeros(len(mesh.edges), dtype=np.int32)
    loops = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("edge_index", loops)
    np.add.at(edges, loops, 1)
    if not len(edges) or not (edges == 2).all():
        return False
    points = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", points)
    points = points.reshape(-1, 3)
    triangles = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int32)
    mesh.loop_triangles.foreach_get("vertices", triangles)
    a, b, c = (points[triangles.reshape(-1, 3)[:, corner]] for corner in range(3))
    volume = float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum()) * (1 if matrix.determinant() > 0 else -1)
    return volume < -1e-9


def scene_facts():
    """Describe the visible geometry so that an agent can continue a scene that it did not write."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    objects, materials, warnings = [], {}, []
    low, high = np.full(3, np.inf), np.full(3, -np.inf)
    rounded = lambda values: [round(float(value), 3) for value in values]
    geometry = geometry_objects()
    for obj in geometry:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        try:
            triangles = len(mesh.loop_triangles)
            inward = triangles > 0 and faces_inward(mesh, evaluated.matrix_world)
        finally:
            evaluated.to_mesh_clear()
        points = world_points(obj, depsgraph)
        if not len(points):
            points = np.array([obj.matrix_world.translation])
        bottom, top = points.min(axis=0), points.max(axis=0)
        low, high = np.minimum(low, bottom), np.maximum(high, top)
        used = [slot.material for slot in obj.material_slots if slot.material]
        materials.update((mat.name, mat) for mat in used)
        if inward:
            warnings.append(f"{obj.name}: its faces point inward. Recalculate the normals.")
        images = {image.name for image in (surface(mat)[2] for mat in used) if image}
        if len(images) > 1:
            warnings.append(f"{obj.name}: a MeshPart keeps one texture and this object has {len(images)}. Split it.")
        entry = {"name": obj.name, "triangles": triangles, "center": rounded((bottom + top) / 2),
                 "size": rounded(top - bottom), "materials": [mat.name for mat in used]}
        if obj.parent_type == "BONE" and obj.parent_bone:
            entry["bone"] = obj.parent_bone
        elif any(modifier.type == "ARMATURE" for modifier in obj.modifiers):
            entry["skinned"] = True
        objects.append(entry)
    warnings.extend(material_warnings(materials.values()))
    clip = lambda text: text if len(text) <= 300 else text[:299] + "…"
    return {
        "triangles": sum(entry["triangles"] for entry in objects),
        "size": rounded(high - low) if objects else [0, 0, 0],
        "count": len(objects),
        "objects": objects[:200],
        "materials": [{"name": name, "color": rounded(surface(mat)[0])} for name, mat in sorted(materials.items())][:100],
        "warnings": [clip(text) for text in warnings[:40]],
    }


def export_fbx(path):
    # Open Cloud drops bone parenting. Give each rigid attachment full weight
    # on its bone in the export copy, after saving the editable scene and GLB.
    for obj in bpy.context.selected_objects:
        if obj.type != "MESH" or obj.parent_type != "BONE":
            continue
        rig, joint, world = obj.parent, obj.parent_bone, obj.matrix_world.copy()
        obj.parent_type = "OBJECT"
        obj.matrix_world = world
        bind_mesh(obj, rig, {joint: dict.fromkeys(range(len(obj.data.vertices)), 1.0)})
    result = bpy.ops.export_scene.fbx(
        filepath=str(path),
        use_selection=True,
        object_types={"EMPTY", "MESH", "ARMATURE", "OTHER"},
        axis_forward="-Z",
        axis_up="Y",
        # Open Cloud imports FBX distances in centimeters. One Blender unit is one stud.
        global_scale=0.01,
        apply_unit_scale=False,
        # Match the local axes used by roblox() for KeyframeSequence poses.
        primary_bone_axis="Z",
        secondary_bone_axis="X",
        bake_anim=False,
        add_leaf_bones=False,
        use_armature_deform_only=True,
        path_mode="COPY",
        embed_textures=True,
    )
    if "FINISHED" not in result or not path.is_file():
        raise RuntimeError("Blender did not produce the model FBX")


# Camera directions around a subject that faces Blender's +Y. The front is three-quarter.
FRONT, SIDE = (-0.38, 0.92, 0.3), (1, 0, 0.12)
MODEL_VIEWS = (FRONT, SIDE, (0.38, -0.92, 0.3), (-1, 0, 0.12), (-0.25, 0.6, 2.4), (0.5, 0.8, -1.1))


def back_faces(objects, depsgraph, pink):
    """Copy the posed geometry with its faces reversed. Roblox draws one side, so the other side shows pink."""
    copies = []
    for obj in objects:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = bpy.data.meshes.new_from_object(evaluated)
        mesh.flip_normals()
        mesh.materials.clear()
        mesh.materials.append(pink)
        for layer in list(mesh.color_attributes):
            mesh.color_attributes.remove(layer)
        layer = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        layer.data.foreach_set("color", (1.0, 0.0, 0.5, 1.0) * len(mesh.loops))
        copy = bpy.data.objects.new("Back faces", mesh)
        copy.matrix_world = evaluated.matrix_world.copy()
        bpy.context.scene.collection.objects.link(copy)
        copies.append(copy)
    return copies


def render_sheet(path, scene, objects, *, end=None):
    """Render six views of a model, or eight moments of a clip from the front and from its right side."""
    width, height = 360, 320
    if end is None:
        frames, directions, columns, rows = [scene.frame_current_final], MODEL_VIEWS, 3, 2
        place = lambda moment, view: (view // 3, view % 3)
    else:
        frames, directions, columns, rows = [round(end * index / 7) for index in range(8)], (FRONT, SIDE), 4, 4
        place = lambda moment, view: (moment // 4 * 2 + view, moment % 4)
    rotations = [(-Vector(direction)).to_track_quat("-Z", "Y") for direction in directions]
    bounds = [[np.full(3, np.inf), np.full(3, -np.inf)] for _ in directions]
    for frame in dict.fromkeys(frames):
        set_frame(scene, frame)
        depsgraph = bpy.context.evaluated_depsgraph_get()
        points = np.concatenate([world_points(obj, depsgraph) for obj in objects])
        for box_, rotation in zip(bounds, rotations):
            seen = points @ np.array(rotation.to_matrix())
            box_[0], box_[1] = np.minimum(box_[0], seen.min(axis=0)), np.maximum(box_[1], seen.max(axis=0))

    camera_data = bpy.data.cameras.new("Contact sheet")
    camera = bpy.data.objects.new("Contact sheet", camera_data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera_data.type = "ORTHO"
    camera.rotation_mode = "QUATERNION"
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = scene.render.pixel_aspect_y = 1
    scene.render.use_border = False
    scene.render.use_compositing = False
    scene.render.use_sequencer = False
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.dither_intensity = 0
    scene.view_settings.view_transform = "Standard"
    shading = scene.display.shading
    shading.light = "STUDIO"
    materials = {slot.material for obj in objects for slot in obj.material_slots if slot.material}
    # Show the baked colors, or the images when the model has some.
    shading.color_type = "TEXTURE" if any(surface(mat)[2] for mat in materials) else "VERTEX"
    for mat in materials:
        mat.diffuse_color = (*surface(mat)[0], 1)
    shading.show_shadows = True
    shading.show_cavity = True
    shading.show_backface_culling = True
    shading.background_type = "WORLD"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("Contact sheet")
    scene.world.color = (0.10, 0.10, 0.10)
    for obj in scene.objects:
        if obj.type in GEOMETRY and obj not in objects:
            obj.hide_render = True
    pink = bpy.data.materials.new("Back faces")
    pink.diffuse_color = (1.0, 0.0, 0.5, 1.0)

    sheet = np.zeros((height * rows, width * columns, 4), dtype=np.float32)
    image_path = path.with_name("tile.png")
    pixels = np.empty(width * height * 4, dtype=np.float32)
    for moment, frame in enumerate(frames):
        set_frame(scene, frame)
        copies = back_faces(objects, bpy.context.evaluated_depsgraph_get(), pink)
        for view, (rotation, (low, high)) in enumerate(zip(rotations, bounds)):
            span = high - low
            scale = 1.08 * max(0.1, span[0], span[1] * width / height)
            camera_data.ortho_scale = scale
            camera_data.clip_end = float(scale + span[2] * 2 + 100)
            center = (low + high) / 2
            camera.location = rotation @ Vector((center[0], center[1], high[2] + max(scale, 1)))
            camera.rotation_quaternion = rotation
            scene.render.filepath = str(image_path)
            bpy.ops.render.render(write_still=True)
            tile = bpy.data.images.load(str(image_path), check_existing=False)
            tile.colorspace_settings.name = "Non-Color"
            tile.pixels.foreach_get(pixels)
            bpy.data.images.remove(tile)
            row, column = place(moment, view)
            # Blender stores the bottom row first.
            bottom, left = (rows - 1 - row) * height, column * width
            sheet[bottom:bottom + height, left:left + width] = pixels.reshape(height, width, 4)
        for copy in copies:
            mesh = copy.data
            bpy.data.objects.remove(copy, do_unlink=True)
            bpy.data.meshes.remove(mesh)
    image = bpy.data.images.new("Contact sheet", width=width * columns, height=height * rows, alpha=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(sheet.ravel())
    image.filepath_raw = str(path)
    image.file_format = "PNG"
    image.save()
    image_path.unlink()
    return frames


def open_scene(path):
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)


def read_job(directory):
    job = json.loads((directory / "job.json").read_text(encoding="utf-8-sig"))
    if not isinstance(job, dict) or job.get("kind") not in ("model", "animation"):
        raise ValueError("job.kind must be model or animation")
    if job.get("preset") not in ("R6", "R15", "Static", "Custom"):
        raise ValueError("job.preset must be R6, R15, Static or Custom")
    name = job.get("name")
    if not isinstance(name, str) or not name.strip() or any(ord(char) < 32 for char in name):
        raise ValueError("job.name must be a nonempty string without control characters")
    if type(job.get("loop")) is not bool or type(job.get("seed")) not in (int, float) or not math.isfinite(job["seed"]):
        raise ValueError("job.loop must be a boolean and job.seed a finite number")
    if job.get("priority", "Action") not in PRIORITIES:
        raise ValueError(f"job.priority must be one of {', '.join(PRIORITIES)}")
    if job["kind"] == "animation" and job["preset"] == "Static":
        raise ValueError("The Static preset supports model jobs only")
    return job


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")


def run_job(directory):
    if bpy.app.version[:2] != (5, 3):
        raise RuntimeError(f"Expected Blender 5.3, found {bpy.app.version_string}")
    job = read_job(directory)
    preset = job["preset"]
    animated = job["kind"] == "animation"
    source = directory / "source.blend"
    model = directory / "model.blend"
    if model.exists() and not animated:
        raise ValueError("model.blend is supported for animation jobs")
    preview_descriptor = None
    separate_preview = source.is_file() and model.is_file()
    if separate_preview:
        open_scene(model)
        preview_descriptor = inspect_rig(find_rig(bpy.context.scene), preset)
    if source.is_file():
        open_scene(source)
    elif model.is_file():
        open_scene(model)
    else:
        new_scene(job)
    scene = bpy.context.scene
    rig = find_rig(scene)
    if animated and rig is not None and not source.is_file():
        fps = scene.render.fps / scene.render.fps_base
        new_action(rig, job["name"], start=1, end=1 + fps)

    edit = directory / "edit.py"
    if edit.is_file():
        api = {
            "__name__": "__main__",
            "__file__": str(edit),
            "bpy": bpy, "Vector": Vector, "Matrix": Matrix, "Euler": Euler, "Quaternion": Quaternion,
            "seed": job["seed"], "job": job.copy(), "job_dir": directory, "scene": scene, "rig": rig, "rng": random.Random(job["seed"]),
            "ROOT": ROOT, "material": material, "box": box, "create_rig": create_rig, "use_rig": use_rig,
            "bind_mesh": bind_mesh, "attach": attach, "new_action": new_action, "pose": pose, "key_pose": key_pose,
            "tween": tween, "marker": marker, "mirror_pose": mirror_pose, "add_ik": add_ik, "sample_pose": sample_pose,
        }
        random.seed(job["seed"])
        printed = io.StringIO()
        try:
            with redirect_stdout(printed):
                exec(compile(edit.read_bytes(), str(edit), "exec"), api)
        finally:
            # The caller shows this stream when the job fails.
            print(printed.getvalue())
            (directory / "output.txt").write_text(printed.getvalue()[-16000:], encoding="utf-8")
    scene = bpy.context.scene
    rig = find_rig(scene)
    bpy.context.view_layer.update()
    if job.get("probe"):
        write_json(directory / "info.json", {"scene": scene_facts()})
        return
    descriptor = inspect_rig(rig, preset)
    if preview_descriptor is not None:
        try:
            same_rig(descriptor, preview_descriptor)
        except ValueError as error:
            raise ValueError(f"{error}. The clip was made on another skeleton. Start it again with fresh.") from None
    signature, root, joints = descriptor
    info = {
        "kind": job["kind"], "name": job["name"], "preset": preset, "rig": signature, "duration": 0.0,
        "loop": job["loop"], "joints": list(joints), "blender": bpy.app.version_string,
        "skeleton": [{"name": name, "parent": joint.parent, "rest": components(roblox(joint.rest)),
                      "part": components(roblox(joint.part)), "c0": components(joint.c0), "c1": components(joint.c1)}
                     for name, joint in joints.items()],
        "rootFrame": components(roblox(root)),
        "previewBoneToRoblox": components(TO_BLENDER),
    }
    if preset in PRESETS:
        info["presetVersion"] = 1

    output = directory
    pack_textures()
    if animated:
        rig.data.pose_position = "POSE"
        action = rig.animation_data.action if rig.animation_data else None
        if action is None or rig.animation_data.action_slot is None:
            raise ValueError("The export armature needs an active Action and Action slot")
        slot = rig.animation_data.action_slot
        bags = [strip.channelbag(slot) for layer in action.layers for strip in layer.strips
                if strip.type == "KEYFRAME"]
        if not any(bag is not None and len(bag.fcurves) for bag in bags):
            if not action.use_frame_range:
                raise ValueError("An empty Action needs an explicit start and end")
            for frame in action.frame_range:
                key_pose(rig, next(iter(joints)), frame)
        duration, samples = sample_action(scene, rig, root, joints, action)
        set_frame(scene, action.frame_range[0])
        action.use_fake_user = True
        info.update(motion=motion_report(samples, joints, job["loop"]), duration=duration, action=action.name, sampleCount=len(samples),
                    frameRange=list(action.frame_range), fps=scene.render.fps / scene.render.fps_base)
        info["markers"] = clip_markers(scene, action, duration)
        info["keyframes"] = write_sequence(output / "export.rbxmx", job, root, joints, samples, info["markers"])
        write_json(output / "poses.json", [
            {"time": time, "joints": part_components(root, joints, matrices)}
            for time, matrices in samples
        ])
    bpy.context.preferences.filepaths.save_version = 0
    if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(output / "result.blend"), copy=True):
        raise RuntimeError("Blender did not save the source scene")
    if animated:
        if separate_preview:
            open_scene(model)
            scene = bpy.context.scene
            rig = find_rig(scene)
            pack_textures()
        bake_preview(scene, rig, job["name"], duration, samples)
    elif rig is not None:
        rig.data.pose_position = "REST"
        bpy.context.view_layer.update()
    select_export_objects(rig)
    info["scene"] = scene_facts()
    with texture_scratch(output), png_images():
        export_glb(output / "preview.glb", animated)
    label_preview(output / "preview.glb", job, signature)
    geometry = export_meshes()
    if not animated:
        export_fbx(output / "export.fbx")
    frames = render_sheet(output / "sheet.png", scene, geometry, end=len(samples) - 1 if animated else None)
    if animated:
        info["sheetTimes"] = [samples[frame][0] for frame in frames]
    write_json(output / "info.json", info)



if __name__ == "__main__":
    try:
        args = sys.argv[sys.argv.index("--") + 1:]
        if len(args) != 1:
            raise ValueError("Pass exactly one job directory after --")
        run_job(Path(args[0]).resolve(strict=True))
    except Exception:
        traceback.print_exc()
        sys.exit(1)
