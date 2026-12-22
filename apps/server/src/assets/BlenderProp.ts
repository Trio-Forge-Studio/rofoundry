import { blenderScript } from "./BlenderScript.ts";

/** Any patch release works. Blender updates itself on Steam, so an exact pin would break. */
export const blenderVersion = "5.3";

const setup = String.raw`
import math
import os
import random
import sys

import bpy
from mathutils import Vector

if "%d.%d" % bpy.app.version[:2] != "${blenderVersion}":
    os._exit(78)

seed = sys.argv[sys.argv.index("--") + 1]
output = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(output, "version.txt"), "w", encoding="utf-8") as file:
    file.write("%d.%d.%d" % bpy.app.version)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)


def material(name, hex_color, metallic=0.0):
    channels = [int(hex_color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    rgba = tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels) + (1.0,)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Roughness"].default_value = 0.68
    shader.inputs["Metallic"].default_value = metallic
    return mat


def finish(name, mat):
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def box(name, pos, size, mat, bevel=0.035):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    obj = finish(name, mat)
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    edge = obj.modifiers.new("Chamfer", "BEVEL")
    edge.width = bevel
    edge.segments = 1
    return obj


`;
const validate = String.raw`
def validate():
    meshes = list(bpy.context.scene.objects)
    if not meshes or any(obj.type != "MESH" or obj.parent or not obj.visible_get() or obj.hide_render for obj in meshes):
        raise ValueError("Create at least one visible mesh and only unparented mesh objects.")
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.convert(target="MESH")
    meshes = list(bpy.context.scene.objects)
    for obj in meshes:
        triangles = len(obj.data.loop_triangles)
        if not 0 < triangles <= 20000:
            raise ValueError(f"{obj.name} has {triangles} triangles. Each mesh needs 1 to 20000.")
    return meshes


try:
    build_script()
    meshes = validate()
except Exception as error:
    with open(os.path.join(output, "error.txt"), "w", encoding="utf-8") as file:
        file.write(f"Blender script: {type(error).__name__}: {error}"[:1500])
    os._exit(79)
`;

const ground = String.raw`
bpy.context.view_layer.update()
bounds = [obj.matrix_world @ vertex.co for obj in meshes for vertex in obj.data.vertices]
bottom = min(corner.z for corner in bounds)
height = max(corner.z for corner in bounds) - bottom
width = max(math.hypot(corner.x, corner.y) for corner in bounds) * 2
`;

const exportFbx = String.raw`
bpy.ops.object.select_all(action="DESELECT")
for obj in meshes:
    obj.location.z -= bottom
    obj.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.export_scene.fbx(filepath=os.path.join(output, "model.fbx"), use_selection=True, object_types={"MESH"},
                         axis_forward="-Z", axis_up="Y", bake_anim=False, add_leaf_bones=False)
`;

const stage = String.raw`
box("Backdrop", (0, 0, -0.11), (200, 200, 0.2), material("Backdrop", "26394d"), 0)
bpy.ops.object.camera_add()
camera = bpy.context.object
camera.data.type = "ORTHO"
camera.data.ortho_scale = max(width * 1.24, height * 1.41)


def light(name, pos, watts, size, color):
    bpy.ops.object.light_add(type="AREA", location=pos)
    obj = bpy.context.object
    obj.name = name
    obj.rotation_euler = (Vector((0, 0, height / 2)) - obj.location).to_track_quat("-Z", "Y").to_euler()
    obj.data.energy = watts
    obj.data.shape = "DISK"
    obj.data.size = size
    obj.data.color = color


light("Key", (-3, -4, 6), 560, 4, (1.0, 0.88, 0.76))
light("Fill", (4, -1, 3), 280, 4, (0.77, 0.87, 1.0))
light("Rim", (0, 4, 5), 680, 3, (0.81, 0.93, 1.0))
scene = bpy.context.scene
scene.camera = camera
scene.world.color = (0.22, 0.22, 0.22)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.threads_mode = "FIXED"
scene.render.threads = 2
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"


def shoot(name, position, pixels, tight=False):
    camera.location = position
    camera.rotation_euler = (Vector((0, 0, height * 0.45)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    if tight:
        turn = camera.rotation_euler.to_matrix()
        seen = [turn.transposed() @ (corner - camera.location) for corner in bounds]
        (left, right), (down, up) = [(min(p[axis] for p in seen), max(p[axis] for p in seen)) for axis in (0, 1)]
        camera.data.ortho_scale = max(right - left, up - down) * 1.08
        camera.location += turn @ Vector(((left + right) / 2, (down + up) / 2, 0))
    scene.render.resolution_x = pixels
    scene.render.resolution_y = pixels
    scene.render.filepath = os.path.join(output, name + ".png")
    bpy.ops.render.render(write_still=True)
`;

const preview = String.raw`
shoot("preview", (4.5, -6.5, 3.45 + height * 0.4), 192)
`;

export const blenderProp = setup + blenderScript + validate + ground + exportFbx + stage + preview;

/** The order of the images on an inspection sheet, left to right, then top to bottom. */
export const inspectionViews = ["front", "side", "back", "top"] as const;

// Opens the stored file instead of the scene that made it, so the agent sees what Roblox gets.
const open = String.raw`
import json
from mathutils import Matrix

source = os.path.join(output, "model.glb")
if os.path.exists(source):
    bpy.ops.import_scene.gltf(filepath=source)
else:
    bpy.ops.import_scene.fbx(filepath=os.path.join(output, "model.fbx"))
bpy.context.view_layer.update()
meshes = [obj for obj in bpy.context.scene.objects
          if obj.type == "MESH" and obj.visible_get() and len(obj.data.loop_triangles)]
if not meshes:
    with open(os.path.join(output, "error.txt"), "w", encoding="utf-8") as file:
        file.write("The file has no visible meshes.")
    os._exit(79)

corners = [obj.matrix_world @ vertex.co for obj in meshes for vertex in obj.data.vertices]
low = Vector([min(corner[axis] for corner in corners) for axis in range(3)])
high = Vector([max(corner[axis] for corner in corners) for axis in range(3)])
counts = {obj.name: len(obj.data.loop_triangles) for obj in meshes}
largest = max(counts, key=counts.get)
with open(os.path.join(output, "facts.json"), "w", encoding="utf-8") as file:
    json.dump({
        "meshes": len(meshes),
        "triangles": sum(counts.values()),
        "largestMesh": {"name": largest, "triangles": counts[largest]},
        "materials": len({slot.material.name for obj in meshes for slot in obj.material_slots if slot.material}),
        "size": [round(value, 3) for value in high - low],
    }, file)

# Roblox draws one side of a face. Paint the other side so a flipped face cannot pass for a good one.
for mat in {slot.material for obj in meshes for slot in obj.material_slots if slot.material}:
    tree = mat.node_tree
    target = tree and tree.get_output_node("CYCLES")
    if not target or not target.inputs["Surface"].links:
        continue
    surface = target.inputs["Surface"].links[0].from_socket
    side = tree.nodes.new("ShaderNodeNewGeometry")
    pink = tree.nodes.new("ShaderNodeEmission")
    pink.inputs["Color"].default_value = (1, 0, 0.5, 1)
    mix = tree.nodes.new("ShaderNodeMixShader")
    tree.links.new(side.outputs["Backfacing"], mix.inputs[0])
    tree.links.new(surface, mix.inputs[1])
    tree.links.new(pink.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], target.inputs["Surface"])

# The camera and lights suit a model about 2 units across.
fit = Matrix.Scale(2 / max(*(high - low), 1e-6), 4) @ Matrix.Translation(
    (-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z))
for obj in bpy.context.scene.objects:
    if obj.type == "LIGHT":
        obj.hide_render = True
    if not obj.parent:
        obj.matrix_world = fit @ obj.matrix_world
`;

const views = String.raw`
shoot("front", (4.5, -6.5, 3.45 + height * 0.4), 384, True)
shoot("side", (7.9, 0, 1 + height * 0.45), 384, True)
shoot("back", (-4.5, 6.5, 3.45 + height * 0.4), 384, True)
shoot("top", (0, -0.01, 9), 384, True)
`;

export const blenderInspection = setup + open + ground + stage + views;
