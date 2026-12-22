import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type AssetCreator, type ProjectId, TargetId } from "@rofoundry/contracts/ipc";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { problem } from "../threads/Conversation.ts";
import { OperationPath } from "./RobloxAssets.ts";

/** Empty while the file is on its way. Roblox then names an operation, and later an asset ID. */
const Receipt = Schema.Struct({
  operation: Schema.optionalKey(OperationPath),
  robloxId: Schema.optionalKey(TargetId),
});
type Receipt = typeof Receipt.Type;
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Receipt));

export interface UploadReceipt {
  readonly read: () => Promise<Receipt | undefined>;
  readonly write: (receipt: Receipt) => Promise<void>;
  readonly clear: () => Promise<void>;
}

/**
 * What the hub knows about sending one version of a file to one creator. It stays on disk after the
 * upload, so the same version never reaches that creator twice.
 */
export function uploadReceipt(
  home: string,
  projectId: ProjectId,
  version: string,
  creator: AssetCreator,
): UploadReceipt {
  const directory = join(home, "projects", projectId, "uploads");
  const id = createHash("sha256")
    .update(JSON.stringify([version, creator.type, creator.id]))
    .digest("hex");
  const path = join(directory, `${id}.json`);
  return {
    read: async () => {
      const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw problem("Could not read the record of this upload in the project's data folder.");
      });
      // A damaged receipt still says that a file was sent.
      return text === undefined ? undefined : Option.getOrElse(decode(text), () => ({}));
    },
    write: async (receipt) => {
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        await mkdir(directory, { recursive: true });
        await writeFile(temporary, JSON.stringify(receipt), {
          flag: "wx",
          mode: 0o600,
          flush: true,
        });
        await rename(temporary, path);
      } catch {
        throw problem("Could not save the upload. Check the available disk space and try again.");
      } finally {
        await rm(temporary, { force: true });
      }
    },
    clear: () => rm(path, { force: true }).catch(() => undefined),
  };
}
