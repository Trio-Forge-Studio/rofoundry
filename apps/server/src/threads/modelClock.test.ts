import { expect, it } from "vitest";
import { modelClock } from "./modelClock.ts";

it("leaves out the time while any tool runs", () => {
  let time = 1000;
  const clock = modelClock(() => time);
  time += 400;
  clock.toolStarted("a");
  time += 5000;
  clock.toolStarted("b");
  clock.toolStarted("b");
  time += 1000;
  clock.toolCompleted("a");
  time += 1000;
  clock.toolCompleted("b");
  clock.toolCompleted("missing");
  time += 600;
  expect(clock.ms()).toBe(1000);
  clock.toolStarted("c");
  time += 9000;
  expect(clock.ms()).toBe(1000);
});
