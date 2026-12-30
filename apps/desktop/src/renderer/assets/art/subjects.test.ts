import type { ArtEntry } from "@rofoundry/contracts";
import { expect, it } from "vitest";
import { listSubjects, motionKind, partLabel, shortName } from "./subjects.ts";

const entry = (file: string, values: Partial<ArtEntry> = {}): ArtEntry => ({
  file,
  name: file,
  kind: "animation",
  rig: "Custom:a",
  joints: [],
  duration: 1,
  loop: false,
  sha256: "a".repeat(64),
  ...values,
});
const files = (clips: readonly ArtEntry[]) => clips.map(({ file }) => file);

it("gives every clip to the models that can play it", () => {
  const dragon = entry("dragon", { kind: "model" });
  const { own, presets } = listSubjects([
    dragon,
    entry("crate", { kind: "model", rig: "Static" }),
    entry("bite", { model: "dragon" }),
    entry("rest", { model: "dragon", loop: true, priority: "Idle" }),
    entry("old", { model: "dragon", rig: "Custom:before" }),
    entry("dash", { rig: "R15" }),
    entry("swim", { rig: "Custom:fish" }),
  ]);
  expect(own.map(({ id }) => id)).toEqual(["dragon", "crate", "swim"]);
  expect(files(own[0]!.clips)).toEqual(["rest", "bite"]);
  expect(files(own[0]!.outdated)).toEqual(["old"]);
  expect(own[1]!.clips).toEqual([]);
  // Nobody made the model of this clip in this worktree, so its own preview shows it.
  expect(own[2]).toMatchObject({ body: { file: "swim" } });
  expect(own[2]!.model).toBeUndefined();
  expect(presets.map(({ id, clips }) => [id, files(clips)])).toEqual([
    ["R6", []],
    ["R15", ["dash"]],
  ]);
});

it("sorts motions by the priority that Roblox gives them", () => {
  expect(motionKind(entry("a", { priority: "Idle" }))).toBe("calm");
  expect(motionKind(entry("a", { priority: "Movement" }))).toBe("moving");
  expect(motionKind(entry("a", { priority: "Action2", loop: true }))).toBe("action");
  expect(motionKind(entry("a", { loop: true }))).toBe("loop");
  expect(motionKind(entry("a"))).toBe("action");
});

it("writes names the way a person reads them", () => {
  expect(shortName("Sólmáni, attaque Éclipse", "Sólmáni, dragon d’éclipse")).toBe(
    "Attaque Éclipse",
  );
  expect(shortName("Rexford walks", "Rex")).toBe("Rexford walks");
  expect(shortName("Sólmáni", "Sólmáni")).toBe("Sólmáni");
  expect(shortName("Tail swipe", "Dragon")).toBe("Tail swipe");
  expect(partLabel("LeftWing_Finger1")).toBe("Left wing finger 1");
});
