import { join } from "node:path";
import { AssetCreator } from "@rofoundry/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { KeyError, keySlot } from "../app/EncryptedKeys.ts";

export { KeyError };
interface Project {
  readonly dataDirectory: string;
  readonly projectId: string;
}

const projectKey = ({ dataDirectory, projectId }: Project) =>
  keySlot(join(dataDirectory, "publishing"), projectId);
const failure = () =>
  new KeyError({
    message: "Cannot read the project key. Check secure storage or enter an Open Cloud key.",
  });

export const writeKey = Effect.fnUntraced(function* (input: Project & { readonly apiKey: string }) {
  if (!/^[!-~]+$/.test(input.apiKey))
    return yield* new KeyError({ message: "Enter a valid Open Cloud key." });
  return yield* projectKey(input).write(input.apiKey).pipe(Effect.mapError(failure));
});

export const readKey = Effect.fnUntraced(function* (input: Project) {
  const value = yield* projectKey(input).read.pipe(Effect.mapError(failure));
  return value ?? (yield* failure());
});

const creatorSlot = ({ dataDirectory, projectId }: Project) =>
  keySlot(join(dataDirectory, "publishing", "creators"), projectId);
const isCreator = Schema.is(AssetCreator);

/** Remembers which Roblox creator receives the project's assets. */
export const writeCreator = ({ type, id }: AssetCreator, project: Project) =>
  creatorSlot(project).write(`${type}:${id}`);

export const removeKey = (project: Project) =>
  projectKey(project).remove.pipe(Effect.mapError(failure));

/** Deletes the project's Open Cloud key and its remembered creator. */
export const removeProjectKeys = (project: Project) =>
  Effect.andThen(projectKey(project).remove, creatorSlot(project).remove);

export const readCreator = (project: Project) =>
  creatorSlot(project).read.pipe(
    Effect.map((value) => {
      const [type, id] = value?.split(":") ?? [];
      const creator = { type, id };
      return isCreator(creator) ? creator : null;
    }),
    Effect.orElseSucceed(() => null),
  );
