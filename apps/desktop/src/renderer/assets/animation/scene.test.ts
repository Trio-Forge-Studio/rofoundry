// @vitest-environment happy-dom
import type { AnimationClip, RigModel } from "@rofoundry/contracts";
import {
  Box3,
  Group,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";
import { afterEach, assert, expect, it, vi } from "vitest";
import { type PlaybackClip, rigPlayback } from "@rofoundry/contracts/motion";
import { partBounds } from "./rigGeometry.ts";
import { mountAnimation } from "./scene.ts";

const gpu = vi.hoisted(() => ({
  render: vi.fn<(scene: Scene, camera: PerspectiveCamera) => void>(),
  dispose: vi.fn(),
}));

vi.mock("three", async (importOriginal) => {
  const three = await importOriginal<typeof import("three")>();
  return {
    ...three,
    WebGLRenderer: class {
      setPixelRatio() {}
      setSize() {}
      render(scene: Scene, camera: PerspectiveCamera) {
        scene.updateMatrixWorld();
        camera.updateMatrixWorld();
        gpu.render(scene, camera);
      }
      dispose = gpu.dispose;
    },
  };
});

const model = {
  version: 1,
  name: "Offset mechanism",
  rootHeight: 0,
  joints: [
    { name: "Base", parent: "HumanoidRootPart", offset: [100, -3, -80], parts: [] },
    {
      name: "Hinge",
      parent: "Base",
      offset: [0, 1, 0],
      parts: [
        {
          shape: "Cylinder",
          color: "#516B82",
          material: "Metal",
          size: [4, 2, 2],
          position: [8, 0, 0],
          rotation: [0, 0, 90],
        },
        {
          shape: "Ball",
          color: "#47EABC",
          material: "Neon",
          size: [2, 2, 2],
          position: [12, -1, 0],
        },
      ],
    },
  ],
  clips: [
    {
      name: "Turn",
      duration: 1,
      loop: false,
      tracks: [{ joint: "Base", keys: [{ time: 1, position: [2, 0, 0], rotation: [0, 90, 0] }] }],
    },
  ],
} as const satisfies RigModel;

let mounted: ReturnType<typeof mountAnimation> | undefined;

function open(clip: PlaybackClip = rigPlayback(model)) {
  const canvas = document.body.appendChild(document.createElement("canvas"));
  Object.defineProperties(canvas, {
    clientWidth: { value: 360 },
    clientHeight: { value: 520 },
  });
  const stage = mountAnimation(canvas, clip);
  mounted = stage;
  const [scene, camera] = gpu.render.mock.lastCall!;
  return { canvas, stage, scene, camera };
}

afterEach(() => {
  mounted?.dispose();
  mounted = undefined;
  document.body.replaceChildren();
  vi.clearAllMocks();
});

function expectPosition(actual: Vector3, expected: readonly [number, number, number]) {
  expect(actual.x).toBeCloseTo(expected[0]);
  expect(actual.y).toBeCloseTo(expected[1]);
  expect(actual.z).toBeCloseTo(expected[2]);
}

it("keeps circular cross-sections tight when their frame rotates", () => {
  const bounds = new Box3();
  const frame = new Matrix4().makeRotationX(Math.PI / 4).scale(new Vector3(4, 2, 2));
  const size = new Vector3();
  expectPosition(partBounds(bounds, "Cylinder", frame).getSize(size), [4, 2, 2]);
  expectPosition(partBounds(bounds, "Block", frame).getSize(size), [
    4,
    2 * Math.SQRT2,
    2 * Math.SQRT2,
  ]);
  frame.scale(new Vector3(0.5, 1, 1));
  expectPosition(partBounds(bounds, "Ball", frame).getSize(size), [2, 2, 2]);
});

it("frames and shadows the authored geometry, including offset parts below the world origin", () => {
  const { stage, scene, camera } = open();
  const hinge = scene.getObjectByName("Hinge")!;
  const [cylinder, lamp] = hinge.children;
  assert(cylinder instanceof Mesh && cylinder.material instanceof MeshStandardMaterial);
  assert(lamp instanceof Mesh && lamp.material instanceof MeshBasicMaterial);
  const vertices = cylinder.geometry.getAttribute("position");
  for (let index = 0; index < vertices.count; index++) {
    expect(Math.abs(vertices.getX(index))).toBeCloseTo(0.5);
  }
  expectPosition(new Vector3(0.5, 0, 0).applyMatrix4(cylinder.matrixWorld), [108, 0, -80]);
  expect(cylinder.material.metalness).toBeGreaterThan(0);
  expect(lamp.material.toneMapped).toBe(false);

  const shadows = scene.children.find((child) => child instanceof Group)!;
  const [cylinderShadow, lampShadow] = shadows.children;
  expect(cylinderShadow!.visible).toBe(true);
  expect(lampShadow!.visible).toBe(true);
  expectPosition(cylinderShadow!.position, [108, -4.012, -80]);
  expectPosition(lampShadow!.position, [112, -4.012, -80]);
  const center = new Vector3(110, -2, -80).project(camera);
  expect(center.x).toBeCloseTo(0);
  expect(center.y).toBeCloseTo(0);
  for (const x of [107, 113]) {
    for (const y of [-4, 0]) {
      for (const z of [-81, -79]) {
        const corner = new Vector3(x, y, z).project(camera);
        expect(Math.max(Math.abs(corner.x), Math.abs(corner.y))).toBeLessThan(1);
      }
    }
  }
  expect(scene.background).toBeNull();
  assert(cylinderShadow instanceof Mesh);
  const ink = cylinderShadow.material.uniforms.ink.value;
  const dark = ink.getHex();
  stage.setLight(true);
  expect(ink.getHex()).not.toBe(dark);
  expect(lamp.material.color.getHexString()).toBe("47eabc");
});

it("keeps the orbit on motion switches and marks the pivot and selected geometry separately", () => {
  const { stage, scene, camera, canvas } = open();
  const hinge = scene.getObjectByName("Hinge")!;
  const outline = scene.children.find((child) => child instanceof LineSegments)!;
  const overlay = scene.children.findLast((child) => child instanceof Group)!;
  const [baseMarker, hingeMarker] = overlay.children;
  canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "+" }));
  const position = camera.position.clone();
  const rotation = camera.quaternion.clone();
  stage.setClip(rigPlayback(model, model.clips[0]));
  stage.draw(1, "Hinge", true);
  expect(scene.getObjectByName("Hinge")).toBe(hinge);
  expect(camera.position).toEqual(position);
  expect(camera.quaternion.equals(rotation)).toBe(true);
  expectPosition(hingeMarker!.position, [102, -2, -80]);
  expectPosition(new Vector3().setFromMatrixPosition(outline.matrix), [102, -2, -90]);
  expectPosition(new Vector3().setFromMatrixScale(outline.matrix), [6, 4, 2]);
  expect(outline.visible).toBe(true);

  stage.draw(1, "Base", false);
  expect(outline.visible).toBe(false);
  expect(baseMarker!.visible).toBe(true);
  expect(hingeMarker!.visible).toBe(false);
  expectPosition(baseMarker!.position, [102, -3, -80]);
});

it("rebuilds revised geometry while retaining the camera and disposes both stages of resources", () => {
  const { stage, scene, camera } = open();
  const oldHinge = scene.getObjectByName("Hinge")!;
  const [oldCylinder] = oldHinge.children;
  assert(oldCylinder instanceof Mesh && oldCylinder.material instanceof MeshStandardMaterial);
  const oldGeometry = vi.fn();
  const oldMaterial = vi.fn();
  oldCylinder.geometry.addEventListener("dispose", oldGeometry);
  oldCylinder.material.addEventListener("dispose", oldMaterial);
  const position = camera.position.clone();
  stage.setClip(rigPlayback({ ...model, rootHeight: 4 }));
  expect(oldGeometry).toHaveBeenCalledOnce();
  expect(oldMaterial).toHaveBeenCalledOnce();
  expect(camera.position).toEqual(position);
  const hinge = scene.getObjectByName("Hinge")!;
  expect(hinge).not.toBe(oldHinge);
  expectPosition(new Vector3().setFromMatrixPosition(hinge.matrixWorld), [100, 2, -80]);
  stage.reset();
  expect(new Vector3(110, 2, -80).project(camera).y).toBeCloseTo(0);

  const nextGeometry = vi.fn();
  const [cylinder] = hinge.children;
  assert(cylinder instanceof Mesh);
  cylinder.geometry.addEventListener("dispose", nextGeometry);
  stage.dispose();
  mounted = undefined;
  expect(nextGeometry).toHaveBeenCalledOnce();
  expect(gpu.dispose).toHaveBeenCalledOnce();
});

it.each(["R6", "R15"] as const)("still poses and selects the %s mannequin", (rig) => {
  const clip = {
    version: 1,
    name: "Look",
    duration: 1,
    loop: false,
    rig,
    tracks: [{ joint: "Head", keys: [{ time: 0.5, rotation: [0, 15, 0] }] }],
  } satisfies AnimationClip;
  const { stage, scene } = open(clip);
  stage.draw(0.5, "Head", true);
  expect(scene.getObjectByName("Head")!.children.length).toBeGreaterThan(0);
  expect(scene.children.find((child) => child instanceof LineSegments)!.visible).toBe(true);
});
