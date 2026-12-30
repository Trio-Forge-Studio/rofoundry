enamel = material("Blue ceramic", (0.16, 0.35, 0.70))
nodes = enamel.node_tree.nodes
texture = bpy.data.images.new("Ceramic glaze", width=16, height=16, alpha=True)
texture.pixels = [
    channel
    for y in range(16)
    for x in range(16)
    for channel in ((0.09, 0.26, 0.58, 1.0) if (x + y) % 8 < 4 else (0.32, 0.67, 0.89, 1.0))
]
texture.pack()
image_node = nodes.new("ShaderNodeTexImage")
image_node.image = texture
nodes.active = image_node
enamel.node_tree.links.new(image_node.outputs["Color"], nodes.get("Principled BSDF").inputs["Base Color"])

box("Base", (2.4, 1.6, 0.25), (0, 0, 0.125), mat=enamel, bevel=0.10)
box("Raised panel", (1.65, 1.05, 0.44), (0, 0, 0.43), mat=enamel, bevel=0.12)
