import type { RigModel, RigPart } from "@rofoundry/contracts";
import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { rigPlayback } from "@rofoundry/contracts/motion";
import { createSampler, partFrame } from "@rofoundry/contracts/motion";

type Shape = RigPart["shape"];
type Material = NonNullable<RigPart["material"]>;

const finishes = {
  SmoothPlastic: { roughness: 0.39 },
  Metal: { roughness: 0.3, metalness: 0.58 },
  Wood: { roughness: 0.76 },
  Slate: { roughness: 0.96 },
} satisfies Record<Exclude<Material, "Neon">, object>;

export interface PartVolume {
  readonly shape: Shape;
  readonly frame: Matrix4;
}

// The frame scales a unit primitive. Each matrix row projects its three local
// axes onto one axis of the bounds. The Cylinder's cap lies in the YZ plane.
export function partBounds(target: Box3, shape: Shape, { elements }: Matrix4) {
  for (let axis = 0; axis < 3; axis++) {
    const x = elements[axis]!;
    const y = elements[axis + 4]!;
    const z = elements[axis + 8]!;
    const center = elements[axis + 12]!;
    const radius =
      0.5 *
      (shape === "Ball"
        ? Math.hypot(x, y, z)
        : Math.abs(x) + (shape === "Cylinder" ? Math.hypot(y, z) : Math.abs(y) + Math.abs(z)));
    target.min.setComponent(axis, center - radius);
    target.max.setComponent(axis, center + radius);
  }
  return target;
}

export function createRigGeometry(model: RigModel) {
  const root = new Group();
  const geometries = {
    Block: new BoxGeometry(1, 1, 1),
    Ball: new SphereGeometry(0.5, 32, 24),
    Cylinder: new CylinderGeometry(0.5, 0.5, 1, 32).rotateZ(-Math.PI / 2),
  };
  const materials = new Map<string, MeshStandardMaterial | MeshBasicMaterial>();
  const bind = createSampler(rigPlayback(model))(0);
  const bindBounds = new Box3();
  const bounds = new Box3();
  const world = new Matrix4();

  function materialFor({ material = "SmoothPlastic", color }: RigPart) {
    const key = material + color;
    let surface = materials.get(key);
    if (!surface) {
      surface =
        material === "Neon"
          ? new MeshBasicMaterial({ color, toneMapped: false })
          : new MeshStandardMaterial({ color, ...finishes[material] });
      materials.set(key, surface);
    }
    return surface;
  }

  const joints = model.joints.map(({ name: joint, parent, parts }) => {
    const body = new Group();
    body.name = joint;
    body.matrixAutoUpdate = false;
    root.add(body);
    const jointBounds = new Box3();
    const bindFrame = bind.get(joint)!.world;
    const volumes = parts.map((part): PartVolume => {
      const { shape } = part;
      const mesh = new Mesh(geometries[shape], materialFor(part));
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(partFrame(part)).scale(new Vector3(...part.size));
      body.add(mesh);
      jointBounds.union(partBounds(bounds, shape, mesh.matrix));
      world.multiplyMatrices(bindFrame, mesh.matrix);
      bindBounds.union(partBounds(bounds, shape, world));
      return { shape, frame: mesh.matrix };
    });
    return { joint, parent, body, bounds: jointBounds, volumes };
  });

  return {
    root,
    joints,
    bindBounds,
    dispose() {
      root.removeFromParent();
      for (const geometry of Object.values(geometries)) geometry.dispose();
      for (const material of materials.values()) material.dispose();
    },
  };
}
