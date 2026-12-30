/** @vitest-environment happy-dom */
import {
  AnimationClip,
  Bone,
  BoxGeometry,
  Group,
  Mesh,
  VectorKeyframeTrack,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mountStage } from "./stage.ts";

const draws = vi.hoisted(() => vi.fn<(scene: Scene, camera: PerspectiveCamera) => void>());
vi.mock("three", async (original) => ({
  ...(await original<typeof import("three")>()),
  WebGLRenderer: class {
    shadowMap = {};
    setSize() {}
    setPixelRatio() {}
    dispose() {}
    render = draws;
  },
}));

let next: FrameRequestCallback | undefined;
let clock = 0;
/** Runs the frames of `seconds`, at 50 per second. */
function run(seconds: number) {
  for (let step = 0; step < Math.round(seconds * 50); step++) {
    const frame = next;
    next = undefined;
    clock += 20;
    frame?.(clock);
  }
}
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) => {
    next = draw;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    next = undefined;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function model() {
  const scene = new Group();
  const hips = new Bone();
  const hand = new Bone();
  hand.name = "Hand";
  hand.position.set(1, 0, 0);
  const blade = new Mesh(new BoxGeometry());
  blade.name = "Blade";
  const guard = new Mesh(new BoxGeometry());
  guard.name = "Guard";
  scene.add(hips.add(hand), blade, guard);
  return { gltf: { scene, scenes: [scene], animations: [] }, hand, blade };
}
/** A clip that moves the hand from one x to another. */
function clip(from: number, to: number, duration = 1) {
  const scene = new Group();
  const hand = new Bone();
  hand.name = "Hand";
  scene.add(hand);
  const track = new VectorKeyframeTrack("Hand.position", [0, duration], [from, 0, 0, to, 0, 0]);
  return { scene, scenes: [scene], animations: [new AnimationClip("Move", duration, [track])] };
}
function mount(clean: (callback: () => void) => void) {
  const stage = mountStage(document.createElement("canvas"));
  clean(() => stage.dispose());
  return stage;
}

it("holds the last pose of a clip that does not loop, and starts again from there", ({
  onTestFinished,
}) => {
  const stage = mount(onTestFinished);
  const { gltf, hand } = model();
  stage.show(gltf, [], false);
  stage.add("slash", clip(2, 10), false);
  expect(hand.position.x).toBe(1);
  stage.play("slash");
  stage.speed(2);
  run(0.8);
  expect(hand.position.x).toBeCloseTo(10);
  expect(stage.state()).toMatchObject({ clip: "slash", playing: false, time: 1 });
  stage.toggle();
  run(0.1);
  expect(stage.state().playing).toBe(true);
  expect(stage.state().time).toBeLessThan(0.3);
});

it("blends from one motion to the next and back to the exact rest pose", ({ onTestFinished }) => {
  const stage = mount(onTestFinished);
  const { gltf, hand } = model();
  stage.show(gltf, [], false);
  stage.add("idle", clip(2, 2), true);
  stage.add("fly", clip(8, 8), true);
  stage.play("idle");
  run(3);
  expect(stage.state().playing).toBe(true);
  expect(hand.position.x).toBeCloseTo(2);
  stage.play("fly");
  run(0.1);
  expect(hand.position.x).toBeGreaterThan(2.5);
  expect(hand.position.x).toBeLessThan(7.5);
  run(0.3);
  expect(hand.position.x).toBeCloseTo(8);
  stage.play(undefined);
  run(0.5);
  expect(hand.position.x).toBe(1);
  expect(stage.state().clip).toBeUndefined();
});

it("shows the exact pose of a moment, even in the middle of a blend", ({ onTestFinished }) => {
  const stage = mount(onTestFinished);
  const { gltf, hand } = model();
  stage.show(gltf, [], false);
  stage.add("idle", clip(100, 100), true);
  stage.add("slash", clip(0, 10), false);
  stage.play("idle");
  run(0.5);
  stage.play("slash");
  run(0.1);
  stage.seek(0.5);
  expect(hand.position.x).toBeCloseTo(5);
  expect(stage.state()).toMatchObject({ playing: false, time: 0.5 });
});

it("keeps the camera and the moment for a new revision, and starts over for another model", ({
  onTestFinished,
}) => {
  const stage = mount(onTestFinished);
  stage.show(model().gltf, [], false);
  stage.add("one", clip(0, 10), false);
  stage.play("one");
  stage.seek(0.5);
  stage.turn(Math.PI / 3, 0);
  run(2);
  const view = draws.mock.lastCall![1].position.clone();

  const revised = model();
  stage.show(revised.gltf, [], true);
  stage.add("two", clip(0, 20), false);
  stage.play("two", true);
  run(2);
  expect(revised.hand.position.x).toBeCloseTo(10);
  expect(stage.state()).toMatchObject({ clip: "two", time: 0.5, playing: false });
  expect(draws.mock.lastCall![1].position.distanceTo(view)).toBeCloseTo(0);

  stage.show(model().gltf, [], false);
  run(0.1);
  expect(stage.state().clip).toBeUndefined();
  expect(draws.mock.lastCall![1].position.distanceTo(view)).toBeGreaterThan(0.5);
});

it("measures a model and hides its parts", ({ onTestFinished }) => {
  const stage = mount(onTestFinished);
  const { gltf, blade } = model();
  expect(stage.show(gltf, [], false)).toMatchObject({
    parts: [
      { name: "Blade", triangles: 12 },
      { name: "Guard", triangles: 12 },
    ],
    triangles: 24,
    size: [1, 1, 1],
  });
  stage.hide(new Set(["Blade"]));
  expect(blade.geometry.drawRange.count).toBe(0);
  stage.hide(new Set());
  expect(blade.geometry.drawRange.count).toBe(36);
});
