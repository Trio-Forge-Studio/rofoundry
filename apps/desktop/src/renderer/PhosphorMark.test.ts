import { ProjectIcon } from "@rofoundry/contracts";
import * as Schema from "effect/Schema";
import { expect, it } from "vitest";

import catalog from "virtual:phosphor-catalog";
import { searchIcons, suggested } from "./PhosphorMark.tsx";

it("offers each Phosphor icon once, and every one can be stored", () => {
  const names = searchIcons("");
  expect(names.length).toBeGreaterThan(1000);
  expect(new Set(names).size).toBe(names.length);
  expect(names).not.toContain("folder-bold");
  const valid = Schema.is(ProjectIcon);
  expect(names.filter((name) => !valid({ kind: "phosphor", name }))).toEqual([]);
});

it("suggests only icons that exist", () => {
  expect(suggested.filter((name) => !catalog[name])).toEqual([]);
});

it("finds icons by words, partial names and exact matches", () => {
  expect(searchIcons("game controller")[0]).toBe("game-controller");
  expect(searchIcons("TREASURE-ch")).toContain("treasure-chest");
  expect(searchIcons("rocket")[0]).toBe("rocket");
  expect(searchIcons("no-such-icon")).toEqual([]);
});
