import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  SkinnedMesh,
  type Intersection,
  type Object3D,
} from "three";

export type Part = { name: string; triangles: number };
type Piece = {
  mesh: Mesh;
  /** The corners of every triangle, and the part that each triangle belongs to. */
  corners: Uint32Array;
  owners: Uint16Array;
  /** The same for the triangles that the mesh shows now. */
  shown: Uint16Array;
  index?: BufferAttribute;
};

/** The loader renames nodes that share a name, and keeps the original one here. */
export const nameOf = (node: Object3D): string => String(node.userData.name ?? node.name);

/** The bone that moves a triangle the most. */
function boneOf(mesh: SkinnedMesh, corners: Uint32Array, first: number) {
  const index = mesh.geometry.getAttribute("skinIndex");
  const weight = mesh.geometry.getAttribute("skinWeight");
  const total = new Map<number, number>();
  for (let corner = first; corner < first + 3; corner++)
    for (let slot = 0; slot < 4; slot++) {
      const bone = index.getComponent(corners[corner]!, slot);
      total.set(bone, (total.get(bone) ?? 0) + weight.getComponent(corners[corner]!, slot));
    }
  let best = 0;
  let most = -1;
  for (const [bone, value] of total)
    if (value > most) {
      best = bone;
      most = value;
    }
  const bone = mesh.skeleton.bones[best];
  return bone ? nameOf(bone) : nameOf(mesh);
}

/**
 * Splits a model into what a person calls its parts: the objects of a rigid model, and the area
 * that each bone moves on a skinned one.
 */
export function splitParts(model: Object3D) {
  const names: string[] = [];
  const counts: number[] = [];
  const ids = new Map<string, number>();
  const pieces = new Map<Object3D, Piece>();
  function id(name: string) {
    const known = ids.get(name);
    if (known !== undefined) return known;
    ids.set(name, names.length);
    counts.push(0);
    return names.push(name) - 1;
  }
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const { index } = node.geometry;
    const length = index?.count ?? node.geometry.getAttribute("position")?.count ?? 0;
    const corners = Uint32Array.from({ length: length - (length % 3) }, (_, at) =>
      index ? index.getX(at) : at,
    );
    const owners = new Uint16Array(corners.length / 3);
    const skinned = node instanceof SkinnedMesh && node.geometry.hasAttribute("skinWeight");
    // An object with several materials loads as a group with one mesh for each.
    const { parent } = node;
    const owner =
      parent instanceof Group && !(parent instanceof Bone) && parent !== model && nameOf(parent)
        ? parent
        : node;
    for (let face = 0; face < owners.length; face++) {
      const part = id(skinned ? boneOf(node, corners, face * 3) : nameOf(owner));
      owners[face] = part;
      counts[part]!++;
    }
    pieces.set(node, { mesh: node, corners, owners, shown: owners });
  });

  function subset({ corners, owners }: Piece, keep: (part: number) => boolean) {
    const faces: number[] = [];
    owners.forEach((part, face) => {
      if (keep(part)) faces.push(face);
    });
    const index = new Uint32Array(faces.length * 3);
    faces.forEach((face, at) => index.set(corners.subarray(face * 3, face * 3 + 3), at * 3));
    return { index: new BufferAttribute(index, 1), faces };
  }

  const list: Part[] = names.map((name, part) => ({ name, triangles: counts[part]! }));
  return {
    list,
    /** The meshes that a ray can hit. */
    meshes: [...pieces.keys()],
    at({ object, faceIndex }: Intersection) {
      const owner = pieces.get(object)?.shown[faceIndex ?? -1];
      return owner === undefined ? undefined : names[owner];
    },
    hide(hidden: ReadonlySet<string>) {
      for (const piece of pieces.values()) {
        const { index, faces } = subset(piece, (part) => !hidden.has(names[part]!));
        const { geometry } = piece.mesh;
        // One buffer serves every change, because the renderer never frees a replaced index.
        piece.index ??= new BufferAttribute(new Uint32Array(piece.corners.length), 1);
        piece.index.array.set(index.array);
        piece.index.needsUpdate = true;
        geometry.setIndex(piece.index);
        geometry.setDrawRange(0, index.count);
        piece.shown = Uint16Array.from(faces, (face) => piece.owners[face]!);
      }
    },
    /** Lays a tint over one part. It follows the bones of the part. */
    tint(name: string, material: MeshBasicMaterial) {
      const target = ids.get(name);
      const layers: Mesh[] = [];
      if (target !== undefined)
        for (const piece of pieces.values()) {
          const { index, faces } = subset(piece, (part) => part === target);
          if (!faces.length) continue;
          const geometry = new BufferGeometry();
          for (const [key, attribute] of Object.entries(piece.mesh.geometry.attributes))
            geometry.setAttribute(key, attribute);
          geometry.setIndex(index);
          const { mesh } = piece;
          const layer =
            mesh instanceof SkinnedMesh
              ? new SkinnedMesh(geometry, material)
              : new Mesh(geometry, material);
          if (mesh instanceof SkinnedMesh && layer instanceof SkinnedMesh)
            layer.bind(mesh.skeleton, mesh.bindMatrix);
          layer.frustumCulled = false;
          layer.renderOrder = 1;
          mesh.add(layer);
          layers.push(layer);
        }
      return () => {
        for (const layer of layers) {
          layer.removeFromParent();
          // The model still draws with these buffers.
          for (const key of Object.keys(layer.geometry.attributes))
            layer.geometry.deleteAttribute(key);
          layer.geometry.dispose();
        }
      };
    },
  };
}
