import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { removeLinuxModels } from "./SpeechServer.ts";

it.effect("removes the models a Linux profile downloaded and keeps the rest of the profile", () =>
  Effect.gen(function* () {
    const home = mkdtempSync(join(tmpdir(), "rofoundry-speech-"));
    const models = join(home, "speech", "models");
    mkdirSync(models, { recursive: true });
    writeFileSync(join(models, "parakeet-unified-en-0.6b-Q8_0.gguf"), "model");
    writeFileSync(join(home, "rofoundry.sqlite"), "");

    yield* removeLinuxModels(home);
    expect(existsSync(models)).toBe(false);
    expect(existsSync(join(home, "rofoundry.sqlite"))).toBe(true);
    yield* removeLinuxModels(home);
  }),
);
