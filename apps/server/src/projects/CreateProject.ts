import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { inLinuxEngine } from "../wsl/Channel.ts";
import { cp, statfs } from "node:fs/promises";
import * as Path from "node:path";
import { promisify } from "node:util";

import {
  type SetupStep,
  validGameName,
  type NewProject,
  type Project,
  ProjectError,
  ProjectId,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { ProjectStore } from "./ProjectStore.ts";

const execute = promisify(execFile);
const error = (reason: string) => new ProjectError({ reason });

export interface Starter {
  readonly template: string;
  readonly prepare: (folder: string) => Effect.Effect<unknown, ProjectError>;
}

const git = (cwd: string, args: string[]) =>
  Effect.tryPromise({
    try: (signal) => execute("git", args, { cwd, windowsHide: true, signal }),
    catch: () =>
      error(
        "Git could not initialize the game. Check your Git installation and folder permissions.",
      ),
  });

export const create = Effect.fn("Projects.create")(
  function* (starter: Starter, input: NewProject, report?: (step: SetupStep) => void) {
    const fs = yield* FileSystem.FileSystem;
    const store = yield* ProjectStore;
    const name = input.name.trim();
    if (!validGameName(name)) {
      return yield* new ProjectError({
        field: "name",
        reason: "Use a valid folder name without slashes or reserved characters.",
      });
    }
    if (!Path.isAbsolute(input.parentFolder))
      return yield* new ProjectError({
        field: "folder",
        reason: "Choose an existing parent folder.",
      });
    const parent = yield* fs.realPath(input.parentFolder).pipe(
      Effect.mapError(
        () =>
          new ProjectError({
            field: "folder",
            reason: "The parent folder could not be found. Choose an existing folder.",
          }),
      ),
    );
    if ((yield* fs.stat(parent)).type !== "Directory")
      return yield* new ProjectError({
        field: "folder",
        reason: "Choose a folder instead of a file.",
      });
    if (inLinuxEngine) {
      const disk = yield* Effect.tryPromise({
        try: () => statfs(parent),
        catch: () => error("Choose a Linux directory."),
      });
      if (/^\/mnt\/[a-z](?:\/|$)/i.test(parent) || disk.type === 0x01021997)
        return yield* error(
          "Choose a directory on the Linux filesystem. Windows mounts can miss edits.",
        );
    }
    const folder = Path.join(parent, name);
    if (yield* fs.exists(folder))
      return yield* new ProjectError({
        field: "existing",
        reason: "That folder already exists. Choose another name.",
      });
    if ((yield* store.list).some((game) => Path.relative(game.folder, folder) === "")) {
      return yield* error("This folder already belongs to a game in your project list.");
    }
    report?.("copying");
    const staging = yield* fs
      .makeTempDirectoryScoped({
        directory: parent,
        prefix: ".rofoundry-",
      })
      .pipe(
        Effect.mapError(
          () =>
            new ProjectError({
              field: "readonly",
              reason: "Choose a folder where you can create files.",
            }),
        ),
      );
    const game = Path.join(staging, "game");
    yield* Effect.tryPromise({
      try: () =>
        cp(starter.template, game, {
          recursive: true,
          filter: (file) =>
            !/^(?:node_modules|out|include|flamework\.build|\.git|\.forge|\.env(?:\..*)?|.*\.(?:tsbuildinfo|rbxlx?(?:\.lock)?))$/i.test(
              Path.basename(file),
            ),
        }),
      catch: () =>
        new ProjectError({
          field: "copy",
          reason: "Could not copy the game starter. Check the installation and folder permissions.",
        }),
    });
    yield* git(game, ["init", "--initial-branch=main"]);
    report?.("installing");
    yield* starter.prepare(game);
    report?.("committing");
    yield* git(game, ["add", "--all"]);
    yield* git(game, [
      "-c",
      "user.name=Rofoundry",
      "-c",
      "user.email=rofoundry@localhost",
      "commit",
      "--no-gpg-sign",
      "-m",
      "Create game from Rofoundry starter",
    ]);
    const project: Project = {
      id: ProjectId.make(randomUUID()),
      name,
      folder,
      icon: { kind: "automatic" as const },
      defaultModel: null,
      defaultProvider: null,
      defaultEffort: null,
      game: null,
      paused: false,
      createdAt: new Date().toISOString(),
    };
    yield* Effect.gen(function* () {
      if (yield* fs.exists(folder))
        return yield* error("That folder already exists. Choose another name.");
      yield* fs.writeFileString(Path.join(game, ".git", "rofoundry-id"), project.id);
      yield* fs.rename(game, folder);
      return yield* store.register(project);
    }).pipe(Effect.uninterruptible);
    return project;
  },
  Effect.scoped,
  Effect.mapError((cause) =>
    cause instanceof ProjectError
      ? cause
      : error(
          "Could not set up the game files. Choose a writable parent folder and check the starter installation.",
        ),
  ),
);
