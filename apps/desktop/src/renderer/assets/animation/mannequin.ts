import type { AnimationJoint } from "@rofoundry/contracts";
import { Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Vector3 } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

type Dimensions = readonly [width: number, height: number, depth: number];
type Offset = readonly [x: number, y: number, z: number];

export function createMannequin() {
  const ceramic = new MeshStandardMaterial({ color: 0xf0e4cc, roughness: 0.48 });
  const blue = new MeshStandardMaterial({ color: 0x285bc1, roughness: 0.44 });
  const graphite = new MeshStandardMaterial({ color: 0x202c40, roughness: 0.64 });
  const rubber = new MeshStandardMaterial({ color: 0x12192a, roughness: 0.94 });
  const brass = new MeshStandardMaterial({ color: 0xf6a144, roughness: 0.46 });
  const glass = new MeshStandardMaterial({
    color: 0x101e35,
    roughness: 0.2,
    emissive: 0x233d67,
    emissiveIntensity: 0.24,
  });
  const glow = new MeshBasicMaterial({ color: 0xb9ffe4, toneMapped: false });
  const root = new Group();
  const geometries = new Map<string, RoundedBoxGeometry>();

  function part(joint: AnimationJoint, size: Vector3) {
    const body = new Group();
    body.name = joint;
    body.matrixAutoUpdate = false;
    root.add(body);
    const [w, h, d] = size.toArray();

    function plate(
      material: MeshStandardMaterial | MeshBasicMaterial,
      [width, height, depth]: Dimensions,
      [x, y, z]: Offset,
      bevel = 0.035,
    ) {
      const key = [w * width, h * height, d * depth, bevel].join("/");
      let geometry = geometries.get(key);
      if (!geometry) {
        geometry = new RoundedBoxGeometry(
          w * width,
          h * height,
          d * depth,
          bevel >= 0.05 ? 2 : 1,
          bevel,
        );
        geometries.set(key, geometry);
      }
      const mesh = new Mesh(geometry, material);
      mesh.position.set(w * x, h * y, d * z);
      body.add(mesh);
      return mesh;
    }

    const left = joint.startsWith("Left");
    const side = left ? -1 : 1;
    const accent = left ? brass : blue;
    switch (joint) {
      case "Head":
        plate(graphite, [0.71, 0.94, 0.77], [0, -0.03, 0], 0.075);
        plate(ceramic, [0.95, 0.86, 0.9], [0, 0.055, 0], 0.095);
        plate(graphite, [0.83, 0.52, 0.11], [0, 0.025, -0.435], 0.05);
        plate(glass, [0.76, 0.43, 0.055], [0, 0.026, -0.465], 0.042);
        for (const x of [-0.168, 0.168]) {
          plate(glow, [0.118, 0.13, 0.014], [x, 0.065, -0.494], 0.025);
          plate(blue, [0.067, 0.019, 0.014], [x * 1.65, -0.073, -0.493], 0.01);
          plate(graphite, [0.09, 0.29, 0.44], [x * 2.7, 0.005, 0.035], 0.05);
          plate(x < 0 ? brass : blue, [0.027, 0.178, 0.23], [x * 2.96, 0.005, 0.035]);
        }
        plate(blue, [0.29, 0.046, 0.5], [0, 0.464, 0.135]);
        plate(graphite, [0.58, 0.48, 0.07], [0, 0.025, 0.447], 0.045);
        for (const y of [-0.073, 0.015, 0.103]) {
          plate(blue, [0.32, 0.045, 0.025], [0, y, 0.487]);
        }
        plate(brass, [0.11, 0.04, 0.027], [-0.19, 0.189, 0.473]);
        break;

      case "Torso":
      case "UpperTorso":
        plate(graphite, [0.94, 0.95, 0.87], [0, -0.01, 0], 0.08);
        plate(ceramic, [0.99, 0.74, 0.87], [0, 0.098, -0.025], 0.083);
        plate(blue, [0.86, 0.19, 0.93], [0, -0.326, 0], 0.045);
        plate(graphite, [0.27, 0.25, 0.064], [-0.236, 0.168, -0.457], 0.035);
        plate(brass, [0.075, 0.108, 0.026], [-0.293, 0.168, -0.491], 0.018);
        for (const y of [0.139, 0.197]) {
          plate(glow, [0.093, 0.017, 0.019], [-0.179, y, -0.49], 0.012);
        }
        for (const x of [-0.38, 0.38]) {
          plate(blue, [0.106, 0.056, 0.037], [x, -0.153, -0.452], 0.016);
        }
        plate(graphite, [0.59, 0.64, 0.13], [0, 0.075, 0.431], 0.06);
        plate(blue, [0.46, 0.5, 0.072], [0, 0.079, 0.468], 0.055);
        for (const y of [-0.05, 0.06, 0.17]) {
          plate(graphite, [0.268, 0.034, 0.021], [0, y, 0.501], 0.012);
        }
        break;

      case "LowerTorso":
        plate(graphite, [0.85, 0.97, 0.86], [0, 0, 0], 0.055);
        plate(blue, [0.98, 0.66, 0.92], [0, -0.085, 0], 0.065);
        plate(ceramic, [0.39, 0.41, 0.072], [0, -0.022, -0.461]);
        plate(brass, [0.105, 0.14, 0.018], [-0.083, -0.022, -0.502], 0.018);
        plate(graphite, [0.46, 0.25, 0.077], [0, -0.075, 0.455]);
        break;

      case "LeftUpperArm":
      case "RightUpperArm":
        plate(graphite, [0.76, 0.97, 0.81], [0, 0, 0], 0.05);
        plate(ceramic, [0.94, 0.72, 0.93], [0, 0.075, 0], 0.061);
        plate(accent, [0.055, 0.39, 0.59], [side * 0.465, 0.139, 0]);
        plate(accent, [0.36, 0.067, 0.055], [side * 0.16, 0.185, -0.461], 0.02);
        break;

      case "LeftLowerArm":
      case "RightLowerArm":
        plate(graphite, [0.76, 0.99, 0.85], [0, 0, 0], 0.05);
        plate(blue, [0.94, 0.62, 0.94], [0, -0.076, 0], 0.05);
        plate(ceramic, [0.055, 0.44, 0.62], [side * 0.465, -0.076, 0]);
        plate(ceramic, [0.28, 0.076, 0.048], [side * 0.16, -0.265, -0.469], 0.018);
        break;

      case "LeftHand":
      case "RightHand":
        plate(graphite, [0.91, 0.98, 0.85], [0, 0, -0.016], 0.05);
        plate(ceramic, [0.74, 0.59, 0.13], [0, -0.08, -0.425]);
        plate(rubber, [0.65, 0.49, 0.13], [0, -0.09, 0.416]);
        break;

      case "Left Arm":
      case "Right Arm":
        plate(graphite, [0.86, 0.98, 0.88], [0, 0, 0], 0.074);
        plate(ceramic, [0.96, 0.48, 0.95], [0, 0.225, 0], 0.078);
        plate(accent, [0.067, 0.26, 0.57], [side * 0.465, 0.267, 0]);
        plate(blue, [0.945, 0.25, 0.94], [0, -0.173, 0], 0.057);
        plate(ceramic, [0.47, 0.075, 0.069], [side * 0.13, -0.2, -0.467], 0.025);
        plate(rubber, [0.87, 0.18, 0.86], [0, -0.4, 0], 0.056);
        break;

      case "LeftUpperLeg":
      case "RightUpperLeg":
        plate(graphite, [0.8, 0.97, 0.87], [0, 0, 0], 0.052);
        plate(ceramic, [0.94, 0.79, 0.91], [0, 0.041, 0], 0.065);
        plate(accent, [0.053, 0.36, 0.37], [side * 0.464, 0.095, 0.015]);
        break;

      case "LeftLowerLeg":
      case "RightLowerLeg":
        plate(graphite, [0.82, 0.98, 0.87], [0, 0, 0], 0.053);
        plate(blue, [0.94, 0.78, 0.93], [0, -0.052, 0], 0.065);
        plate(ceramic, [0.66, 0.56, 0.076], [0, -0.035, -0.463]);
        plate(brass, [0.23, 0.72, 0.053], [0, 0.04, 0.453]);
        break;

      case "LeftFoot":
      case "RightFoot":
        plate(rubber, [0.99, 0.36, 0.99], [0, -0.32, 0], 0.039);
        plate(blue, [0.95, 0.68, 0.96], [0, 0.107, 0], 0.067);
        plate(ceramic, [0.82, 0.42, 0.24], [0, 0.005, -0.376], 0.053);
        plate(brass, [0.35, 0.16, 0.06], [0, 0.08, 0.471]);
        break;

      case "Left Leg":
      case "Right Leg":
        plate(graphite, [0.86, 0.98, 0.87], [0, 0, 0], 0.072);
        plate(ceramic, [0.95, 0.46, 0.93], [0, 0.231, 0], 0.078);
        plate(accent, [0.054, 0.247, 0.41], [side * 0.466, 0.224, 0.02]);
        plate(blue, [0.94, 0.4, 0.97], [0, -0.222, 0], 0.07);
        plate(ceramic, [0.67, 0.27, 0.073], [0, -0.236, -0.464]);
        plate(brass, [0.31, 0.06, 0.054], [0, -0.355, 0.462]);
        plate(rubber, [0.98, 0.115, 0.99], [0, -0.4425, 0], 0.045);
        break;
    }
    return body;
  }

  return {
    root,
    part,
    dispose() {
      root.removeFromParent();
      for (const geometry of geometries.values()) geometry.dispose();
      for (const material of [ceramic, blue, graphite, rubber, brass, glass, glow]) {
        material.dispose();
      }
    },
  };
}
