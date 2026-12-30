import { inflateSync } from "node:zlib";
import * as Schema from "effect/Schema";
import { Color, Matrix3, Matrix4, Quaternion, Vector3 } from "three";

const Index = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const Numbers = Schema.Array(Schema.Finite);
const TextureRef = Schema.optionalKey(Schema.Struct({ index: Index }));
const Document = Schema.fromJsonString(
  Schema.Struct({
    scene: Schema.optionalKey(Index),
    scenes: Schema.Array(Schema.Struct({ nodes: Schema.optionalKey(Schema.Array(Index)) })),
    nodes: Schema.Array(
      Schema.Struct({
        name: Schema.optionalKey(Schema.String),
        children: Schema.optionalKey(Schema.Array(Index)),
        matrix: Schema.optionalKey(Numbers),
        translation: Schema.optionalKey(Numbers),
        rotation: Schema.optionalKey(Numbers),
        scale: Schema.optionalKey(Numbers),
        mesh: Schema.optionalKey(Index),
        skin: Schema.optionalKey(Index),
      }),
    ),
    meshes: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          primitives: Schema.Array(
            Schema.Struct({
              attributes: Schema.Record(Schema.String, Index),
              indices: Schema.optionalKey(Index),
              material: Schema.optionalKey(Index),
              mode: Schema.optionalKey(Index),
            }),
          ),
        }),
      ),
    ),
    skins: Schema.optionalKey(
      Schema.Array(Schema.Struct({ joints: Schema.Array(Index), inverseBindMatrices: Index })),
    ),
    accessors: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          bufferView: Schema.optionalKey(Index),
          byteOffset: Schema.optionalKey(Index),
          componentType: Schema.Int,
          normalized: Schema.optionalKey(Schema.Boolean),
          count: Index,
          type: Schema.String,
        }),
      ),
    ),
    bufferViews: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          byteOffset: Schema.optionalKey(Index),
          byteLength: Index,
          byteStride: Schema.optionalKey(Index),
        }),
      ),
    ),
    materials: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          pbrMetallicRoughness: Schema.optionalKey(
            Schema.Struct({
              baseColorFactor: Schema.optionalKey(Numbers),
              baseColorTexture: TextureRef,
            }),
          ),
        }),
      ),
    ),
    textures: Schema.optionalKey(
      Schema.Array(Schema.Struct({ source: Schema.optionalKey(Index) })),
    ),
    images: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          bufferView: Schema.optionalKey(Index),
          mimeType: Schema.optionalKey(Schema.String),
        }),
      ),
    ),
  }),
);
type Document = typeof Document.Type;

const components: Record<
  number,
  { bytes: number; unit: number; read: (b: Buffer, at: number) => number }
> = {
  5121: { bytes: 1, unit: 255, read: (b, at) => b.readUInt8(at) },
  5123: { bytes: 2, unit: 65535, read: (b, at) => b.readUInt16LE(at) },
  5125: { bytes: 4, unit: 1, read: (b, at) => b.readUInt32LE(at) },
  5126: { bytes: 4, unit: 1, read: (b, at) => b.readFloatLE(at) },
};
const widths: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function open(glb: Buffer) {
  if (glb.length < 28 || glb.toString("ascii", 0, 4) !== "glTF") throw new Error("Not a GLB file.");
  const start = 20 + glb.readUInt32LE(12);
  const document = Schema.decodeSync(Document)(glb.toString("utf8", 20, start));
  const body = glb.subarray(start + 8, start + 8 + glb.readUInt32LE(start));
  const view = (index: number) => {
    const { byteOffset = 0, byteLength, byteStride } = document.bufferViews![index]!;
    return { bytes: body.subarray(byteOffset, byteOffset + byteLength), byteStride };
  };
  const accessor = (index: number) => {
    const {
      bufferView,
      byteOffset = 0,
      componentType,
      normalized,
      count,
      type,
    } = document.accessors![index]!;
    const component = components[componentType];
    const width = widths[type];
    if (!component || !width || bufferView === undefined) throw new Error("Unsupported GLB data.");
    const { bytes, byteStride = component.bytes * width } = view(bufferView);
    const values = new Float64Array(count * width);
    for (let row = 0; row < count; row++)
      for (let column = 0; column < width; column++) {
        const value = component.read(
          bytes,
          byteOffset + row * byteStride + column * component.bytes,
        );
        values[row * width + column] = normalized ? value / component.unit : value;
      }
    return { values, count, width };
  };
  return { document, view, accessor };
}

/** Reads the 8 or 16-bit PNG files that Blender writes, and shrinks them to at most `limit` pixels. */
export function decodePng(png: Buffer, limit: number) {
  if (png.toString("latin1", 1, 4) !== "PNG") return undefined;
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const depth = png.readUInt8(24);
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[png.readUInt8(25)];
  if (!channels || (depth !== 8 && depth !== 16) || png.readUInt8(28) !== 0) return undefined;
  if (!width || !height || width * height > 4096 * 4096) return undefined;
  const parts: Buffer[] = [];
  for (let at = 8; at + 8 <= png.length; at += 12 + png.readUInt32BE(at))
    if (png.toString("latin1", at + 4, at + 8) === "IDAT")
      parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const step = channels * (depth / 8);
  const stride = width * step;
  const data = inflateSync(Buffer.concat(parts), { maxOutputLength: (stride + 1) * height });
  let above = Buffer.alloc(stride);
  const factor = Math.max(1, Math.ceil(Math.max(width, height) / limit));
  const small = { width: Math.ceil(width / factor), height: Math.ceil(height / factor) };
  const sums = new Float64Array(small.width * small.height * 5);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const line = data.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const left = i >= step ? line[i - step]! : 0;
      const up = above[i]!;
      const corner = i >= step ? above[i - step]! : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const target = left + up - corner;
        const [a, b, c] = [left, up, corner].map((value) => Math.abs(target - value));
        guess = a! <= b! && a! <= c! ? left : b! <= c! ? up : corner;
      }
      line[i] = (line[i]! + guess) & 255;
    }
    above = line;
    for (let x = 0; x < width; x++) {
      const at = x * step;
      const sample = depth / 8;
      const gray = channels < 3;
      const target = (Math.floor(y / factor) * small.width + Math.floor(x / factor)) * 5;
      for (let c = 0; c < 3; c++) sums[target + c]! += line[at + (gray ? 0 : c * sample)]!;
      sums[target + 3]! += channels % 2 ? 255 : line[at + (channels - 1) * sample]!;
      sums[target + 4]!++;
    }
  }
  const pixels = Buffer.alloc(small.width * small.height * 4);
  for (let i = 0; i < small.width * small.height; i++)
    for (let c = 0; c < 4; c++) pixels[i * 4 + c] = Math.round(sums[i * 5 + c]! / sums[i * 5 + 4]!);
  return { ...small, pixels };
}

/** Assigns each distinct row an index, so that shared corners stay shared in Studio. */
function pool(bytes: number, write: (buffer: Buffer, at: number, row: readonly number[]) => void) {
  const known = new Map<string, number>();
  const rows: Array<readonly number[]> = [];
  return {
    add(row: readonly number[]) {
      const key = row.join();
      const index = known.get(key) ?? rows.length;
      if (index === rows.length) {
        known.set(key, index);
        rows.push(row);
      }
      return index;
    },
    rows,
    pack() {
      const buffer = Buffer.alloc(rows.length * bytes);
      rows.forEach((row, index) => write(buffer, index * bytes, row));
      return buffer;
    },
  };
}
const floats = (buffer: Buffer, at: number, row: readonly number[]) =>
  row.forEach((value, index) => buffer.writeFloatLE(value, at + index * 4));
const round = (value: number) => Math.fround(Math.round(value * 1e5) / 1e5) || 0;

// Blender keeps its own bone axes in a GLB. The FBX and the clips use Roblox axes.
const boneAxes = new Matrix4().makeRotationX(Math.PI / 2);
/** A CFrame's components. */
const frame = (matrix: Matrix4) => {
  const e = matrix.elements;
  return [e[12], e[13], e[14], e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]].map(
    (value) => Math.round(value * 1e6) / 1e6 || 0,
  );
};

/**
 * Turns a model preview into the data that `loadModel` builds in Studio. Every number is in studs
 * and in Roblox axes, relative to the model's origin.
 */
export function studioModel(glb: Buffer) {
  const { document, view, accessor } = open(glb);
  const { nodes } = document;
  const world = new Map<number, Matrix4>();
  const parents = new Map<number, number>();
  const visit = (index: number, parent: Matrix4) => {
    const node = nodes[index];
    if (!node || world.has(index)) return;
    const local = node.matrix
      ? new Matrix4().fromArray([...node.matrix])
      : new Matrix4().compose(
          new Vector3(...(node.translation ?? [0, 0, 0])),
          new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
          new Vector3(...(node.scale ?? [1, 1, 1])),
        );
    const matrix = parent.clone().multiply(local);
    world.set(index, matrix);
    for (const child of node.children ?? []) {
      parents.set(child, index);
      visit(child, matrix);
    }
  };
  for (const root of document.scenes[document.scene ?? 0]?.nodes ?? []) visit(root, new Matrix4());

  // The skins of one armature list the same joints.
  const joints = [...new Set((document.skins ?? []).flatMap((skin) => skin.joints))].filter(
    (joint) => world.has(joint),
  );
  const ancestor = (index: number): number => {
    for (let at = parents.get(index); at !== undefined; at = parents.get(at)) {
      const found = joints.indexOf(at);
      if (found >= 0) return found;
    }
    return -1;
  };
  const depth = (index: number): number => {
    const parent = parents.get(index);
    return parent === undefined ? 0 : 1 + depth(parent);
  };
  // Studio creates a parent before its children.
  joints.sort((a, b) => depth(a) - depth(b) || a - b);
  const bones = joints.map((joint) => ({
    name: nodes[joint]!.name ?? "Bone",
    parent: ancestor(joint),
    frame: frame(world.get(joint)!.clone().multiply(boneAxes)),
  }));

  const textures: Array<{ width: number; height: number; pixels: string }> = [];
  const loaded = new Map<number, number | undefined>();
  const texture = (reference: number | undefined) => {
    const source = reference === undefined ? undefined : document.textures?.[reference]?.source;
    if (source === undefined) return undefined;
    if (loaded.has(source)) return loaded.get(source);
    const image = document.images?.[source];
    const decoded =
      image?.bufferView === undefined ? undefined : decodePng(view(image.bufferView).bytes, 512);
    const index = decoded && textures.length;
    if (decoded) {
      const { width, height, pixels } = decoded;
      textures.push({ width, height, pixels: pixels.toString("base64") });
    }
    loaded.set(source, index);
    return index;
  };

  const parts = [...world].flatMap(([index, matrix]) => {
    const node = nodes[index]!;
    const mesh = node.mesh === undefined ? undefined : document.meshes?.[node.mesh];
    if (!mesh) return [];
    const holder = ancestor(index);
    const rigged = node.skin !== undefined || holder >= 0;
    const skin = node.skin === undefined ? undefined : document.skins![node.skin]!;
    const bind = skin && accessor(skin.inverseBindMatrices);
    const palette =
      skin &&
      skin.joints.map((joint, row) => ({
        bone: joints.indexOf(joint),
        matrix: (world.get(joint) ?? new Matrix4())
          .clone()
          .multiply(new Matrix4().fromArray(bind!.values, row * 16)),
      }));
    const vertices = pool(rigged ? 28 : 12, (buffer, at, row) => {
      floats(buffer, at, row.slice(0, 3));
      if (!rigged) return;
      row.slice(3, 7).forEach((bone, slot) => buffer.writeUInt16LE(bone, at + 12 + slot * 2));
      row.slice(7, 11).forEach((weight, slot) => buffer.writeUInt16LE(weight, at + 20 + slot * 2));
    });
    const normals = pool(12, floats);
    const uvs = pool(8, floats);
    const colors = pool(3, (buffer, at, row) =>
      row.forEach((value, channel) => buffer.writeUInt8(value, at + channel)),
    );
    const corners: number[] = [];
    let image: number | undefined;
    for (const primitive of mesh.primitives) {
      if (primitive.mode !== undefined && primitive.mode !== 4) continue;
      const { POSITION, NORMAL, TEXCOORD_0, COLOR_0, JOINTS_0, WEIGHTS_0 } = primitive.attributes;
      if (POSITION === undefined) continue;
      const read = (at: number | undefined) => (at === undefined ? undefined : accessor(at));
      const [position, normal, uv, color, bound, weight] = [
        accessor(POSITION),
        ...[NORMAL, TEXCOORD_0, COLOR_0, JOINTS_0, WEIGHTS_0].map(read),
      ] as const;
      const material =
        primitive.material === undefined
          ? undefined
          : document.materials?.[primitive.material]?.pbrMetallicRoughness;
      image ??= texture(material?.baseColorTexture?.index);
      const flat = material?.baseColorFactor ?? [1, 1, 1];
      const corner = Array.from({ length: position.count }, (_, row) => {
        const at = new Vector3().fromArray(position.values, row * 3);
        const facing = normal
          ? new Vector3().fromArray(normal.values, row * 3)
          : new Vector3(0, 1, 0);
        let binding: number[] = [];
        let transform = matrix;
        if (palette && bound && weight) {
          const influences = Array.from({ length: 4 }, (__, slot) => ({
            ...palette[bound.values[row * 4 + slot]!]!,
            weight: weight.values[row * 4 + slot]!,
          })).filter((entry) => entry.weight > 0 && entry.bone >= 0);
          const total = influences.reduce((sum, entry) => sum + entry.weight, 0) || 1;
          transform = new Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
          for (const entry of influences)
            entry.matrix.elements.forEach((value, cell) => {
              transform.elements[cell]! += (value * entry.weight) / total;
            });
          const padded = Array.from({ length: 4 }, (__, slot) => influences[slot]);
          binding = [
            ...padded.map((entry) => entry?.bone ?? 0),
            ...padded.map((entry) => (entry ? Math.round((entry.weight / total) * 65535) : 0)),
          ];
        } else if (rigged) binding = [Math.max(holder, 0), 0, 0, 0, 65535, 0, 0, 0];
        at.applyMatrix4(transform);
        facing.applyMatrix3(new Matrix3().getNormalMatrix(transform)).normalize();
        const shade = (channel: number) =>
          (flat[channel] ?? 1) * (color ? color.values[row * color.width + channel]! : 1);
        const paint = new Color(shade(0), shade(1), shade(2));
        // A GLB stores linear colors. Color3 and vertex colors are sRGB.
        paint.convertLinearToSRGB();
        return [
          vertices.add([...at.toArray().map(round), ...binding]),
          normals.add(facing.toArray().map(round)),
          uvs.add(uv ? [round(uv.values[row * 2]!), round(uv.values[row * 2 + 1]!)] : [0, 0]),
          colors.add(
            paint.toArray().map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255)),
          ),
        ];
      });
      const order =
        primitive.indices === undefined ? undefined : accessor(primitive.indices).values;
      const count = order?.length ?? position.count;
      const mirrored = !palette && matrix.determinant() < 0;
      for (let at = 0; at + 2 < count; at += 3)
        for (const offset of mirrored ? [0, 2, 1] : [0, 1, 2])
          corners.push(...corner[order ? order[at + offset]! : at + offset]!);
    }
    const largest = Math.max(vertices.rows.length, normals.rows.length, uvs.rows.length);
    if (!corners.length) return [];
    if (largest > 65535)
      throw new Error(`${node.name ?? "A mesh"} has too many vertices for Studio. Split it.`);
    const header = Buffer.alloc(20);
    [vertices, normals, uvs, colors].forEach(({ rows }, slot) =>
      header.writeUInt32LE(rows.length, slot * 4),
    );
    header.writeUInt32LE(corners.length / 12, 16);
    const triangles = Buffer.alloc(corners.length * 2);
    corners.forEach((value, slot) => triangles.writeUInt16LE(value, slot * 2));
    const bytes = Buffer.concat([
      header,
      vertices.pack(),
      normals.pack(),
      uvs.pack(),
      colors.pack(),
      triangles,
    ]);
    return [
      {
        name: node.name ?? "Mesh",
        rigged,
        ...(image === undefined ? {} : { texture: image }),
        mesh: bytes.toString("base64"),
      },
    ];
  });
  return { bones, textures, parts };
}
