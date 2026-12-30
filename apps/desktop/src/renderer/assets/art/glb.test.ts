import { AnimationClip, Bone, Group, Mesh, QuaternionKeyframeTrack } from "three";
import { AnimationMixer } from "three";
import { expect, it } from "vitest";
import { retarget } from "./glb.ts";

function named<T extends { name: string; userData: Record<string, unknown> }>(
  node: T,
  name: string,
  original = name,
) {
  node.name = name;
  node.userData.name = original;
  return node;
}

it("plays a clip on the same bone of another file, whatever names the loader gave", () => {
  const source = new Group().add(named(new Bone(), "Head"));
  const turn = new QuaternionKeyframeTrack("Head.quaternion", [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]);
  const unknown = new QuaternionKeyframeTrack("Tail.quaternion", [0], [0, 0, 0, 1]);
  const head = named(new Bone(), "Head_1", "Head");
  const model = new Group().add(named(new Mesh(), "Head"), head);

  const [clip] = retarget(
    { scene: source, animations: [new AnimationClip("Nod", 1, [turn, unknown])] },
    model,
  );
  const mixer = new AnimationMixer(model);
  mixer.clipAction(clip!).play();
  mixer.setTime(0.999);
  expect(clip!.tracks).toHaveLength(1);
  expect(head.quaternion.y).toBeCloseTo(1, 1);
  expect(() => retarget({ scene: source, animations: [clip!] }, new Group())).toThrow("no bone");
});
