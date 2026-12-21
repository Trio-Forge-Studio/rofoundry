import * as Schema from "effect/Schema";
import { workspaceValue } from "../workspaceStorage.ts";

export const contributionsDisabled = workspaceValue(
  "disable-asset-contributions-v1",
  Schema.Boolean,
);
