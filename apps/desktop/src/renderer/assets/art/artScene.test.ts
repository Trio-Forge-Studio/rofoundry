/** @vitest-environment happy-dom */
import {
  AnimationClip,
  Bone,
  BoxGeometry,
  Group,
  Mesh,
  VectorKeyframeTrack,
  type OrthographicCamera,
  type Scene,
} from "three";
import { expect, it, vi } from "vitest";
import { mountArt, type PlaybackState } from "./artScene.ts";

const draws = vi.hoisted(() => vi.fn<(scene: Scene, camera: OrthographicCamera) => void>());
vi.mock("three", async (original) => ({
  ...(await original<typeof import("three")>()),
  WebGLRenderer: class {
    setSize() {}
    setPixelRatio() {}
    dispose() {}
    render = draws;
  },
}));

function preview(distance: number, duration: number) {
  const scene = new Group();
  const hips = new Bone();
  const hand = new Bone();
  hand.name = "Hand";
  hand.position.set(1, 0, 0);
  hips.add(hand);
  scene.add(hips, new Mesh(new BoxGeometry()));
  const clip = new AnimationClip("Test move", duration, [
    new VectorKeyframeTrack("Hand.position", [0, duration], [2, 0, 0, distance, 0, 0]),
  ]);
  const gltf = { scene, scenes: [scene], animations: [clip] };
  return { gltf, hand };
}

it("preserves the camera and playhead when replacing a preview, with exact rest and end poses", ({
  onTestFinished,
}) => {
  const changed = vi.fn<(state: PlaybackState) => void>();
  const stage = mountArt(document.createElement("canvas"), changed);
  onTestFinished(() => stage.dispose());
  const original = preview(6, 2);
  stage.replace(original.gltf, true, [], false);
  stage.seek(1.5);
  expect(original.hand.position.x).toBeCloseTo(5);
  stage.showBones();
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ bones: true, hasBones: true }),
  );

  stage.orbit.rotateLeft(Math.PI / 3);
  const position = draws.mock.lastCall?.[1].position.clone();
  const alternate = preview(10, 4);
  stage.replace(alternate.gltf, true, [], false);
  expect(draws.mock.lastCall?.[1].position).toEqual(position);
  expect(changed).toHaveBeenLastCalledWith(
    expect.objectContaining({ time: 1.5, duration: 4, bones: true }),
  );
  expect(alternate.hand.position.x).toBeCloseTo(5);

  stage.seek(4);
  expect(alternate.hand.position.x).toBe(10);
  stage.restPose();
  expect(alternate.hand.position.x).toBe(1);
  stage.restPose();
  expect(alternate.hand.position.x).toBe(10);
});

it("plays a non-looping clip through its last frame at the selected speed", ({
  onTestFinished,
}) => {
  let next: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) => {
    next = draw;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    next = undefined;
  });
  const changed = vi.fn<(state: PlaybackState) => void>();
  const stage = mountArt(document.createElement("canvas"), changed);
  onTestFinished(() => {
    stage.dispose();
    vi.unstubAllGlobals();
  });
  const { gltf, hand } = preview(10, 1);
  stage.replace(gltf, true, [], false);
  stage.seek(0.7);
  stage.speed(2);
  stage.toggle();
  next?.(100);
  next?.(200);
  expect(hand.position.x).toBeCloseTo(9.2);
  next?.(300);
  expect(hand.position.x).toBe(10);
  expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ time: 1, playing: false }));
});
