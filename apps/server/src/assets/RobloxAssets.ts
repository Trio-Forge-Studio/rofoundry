import { setTimeout as delay } from "node:timers/promises";
import { type AssetMime, AssetName, ThreadError } from "@rofoundry/contracts";
import { TargetId } from "@rofoundry/contracts/ipc";
import * as Schema from "effect/Schema";
import { problem } from "../threads/Conversation.ts";
import { assetBlob } from "./AssetBlob.ts";
import type { UploadReceipt } from "./UploadReceipt.ts";

const assetsApi = "https://apis.roblox.com/assets/v1";
const maxBytes = 20_000_000;
const uploadTimeoutMs = 120_000;
const pollIntervalMs = 1000;
export const animationMime = "model/x-rbxm";
type UploadMime = AssetMime | typeof animationMime;
const formats: Partial<Record<UploadMime, { type: string; filename: string }>> = {
  "image/png": { type: "Image", filename: "asset.png" },
  "audio/mpeg": { type: "Audio", filename: "asset.mp3" },
  "model/fbx": { type: "Model", filename: "asset.fbx" },
  // Roblox reads the XML form of a model file too.
  [animationMime]: { type: "Animation", filename: "animation.rbxmx" },
};
export const OperationPath = Schema.String.check(Schema.isPattern(/^operations\/[A-Za-z0-9_-]+$/));
const robloxId = TargetId.check(
  Schema.makeFilter((id) => id.length < 19 || id <= "9223372036854775807"),
);
const validCreator = Schema.is(
  Schema.Struct({ type: Schema.Literals(["user", "group"]), id: robloxId }),
);
const validName = Schema.is(AssetName);
const Operation = Schema.Struct({
  path: OperationPath,
  done: Schema.optionalKey(Schema.Boolean),
  error: Schema.optionalKey(Schema.Struct({ code: Schema.Int })),
  response: Schema.optionalKey(
    Schema.Struct({
      assetId: Schema.Union([
        robloxId,
        Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })),
      ]),
      path: Schema.optionalKey(Schema.String),
    }),
  ),
});
const isOperation = Schema.is(Operation);

interface UploadInput {
  readonly name: string;
  readonly mime: UploadMime;
  readonly bytes: Buffer;
  readonly creatorType: "user" | "group";
  readonly creatorId: string;
  readonly apiKey: string;
  /** The creator checked Roblox after an uncertain upload and wants to send the file again. */
  readonly again?: boolean | undefined;
}

/** Roblox may or may not have the file. Only the creator can tell, so nothing sends it again. */
const uncertain = () =>
  new ThreadError({
    operation: "uncertainUpload",
    reason:
      "Could not confirm the Roblox asset upload. Check Creator Dashboard before uploading again.",
  });
const pending = () =>
  problem("Roblox has not confirmed this asset upload yet. Try again to check it.");

const denied =
  "Roblox denied the asset upload. Check the creator and the API key's Assets Read and Write permissions.";

// Node reports these before it sends anything.
const neverSent = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "UND_ERR_CONNECT_TIMEOUT"]);
function unreachable(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  return cause instanceof Error && "code" in cause && neverSent.has(String(cause.code));
}

/**
 * Sends the file at most once per receipt and returns its Roblox ID. Roblox documents no
 * idempotency key, so the receipt is written before the file leaves and a retry picks up from it.
 */
export async function uploadRobloxAsset(
  { name, mime, bytes, creatorType, creatorId, apiKey, again }: UploadInput,
  receipt: UploadReceipt,
  interrupt?: AbortSignal,
): Promise<string> {
  if (!validCreator({ type: creatorType, id: creatorId }))
    throw problem("Enter a valid Roblox user or group ID.");
  if (!validName(name)) throw problem("Enter a valid asset name.");
  if (!/^[!-~]+$/.test(apiKey)) throw problem("Enter a valid Roblox Open Cloud API key.");
  const format = formats[mime];
  if (!format) throw problem("Roblox uploads in Rofoundry require PNG, MP3, FBX or RBXMX files.");
  if (bytes.length === 0 || bytes.length > maxBytes)
    throw problem("The Roblox asset file must contain data and be at most 20 MB.");
  if (interrupt?.aborted) throw problem("The Roblox asset upload was canceled.");

  const timeout = AbortSignal.timeout(uploadTimeoutMs);
  const signal = interrupt ? AbortSignal.any([interrupt, timeout]) : timeout;
  const options = { headers: { "x-api-key": apiKey }, redirect: "error" as const, signal };
  const request = async (path: string, init?: { method: string; body: FormData }) => {
    const response = await fetch(`${assetsApi}/${path}`, { ...options, ...init });
    const { status } = response;
    if (response.ok) return { status, state: (await response.json()) as unknown };
    void response.body?.cancel().catch(() => undefined);
    return { status, state: undefined };
  };
  const rejected = async (reason: string) => {
    await receipt.clear();
    return problem(reason);
  };
  const finish = async ({ path, error, response }: typeof Operation.Type) => {
    if (error) throw await rejected(`Roblox rejected the asset upload (code ${error.code}).`);
    if (!response) throw uncertain();
    const id = String(response.assetId);
    if (response.path !== undefined && response.path !== `assets/${id}`) throw uncertain();
    // The caller still has to save the ID. If this write fails, a retry asks Roblox for it again.
    await receipt.write({ operation: path, robloxId: id }).catch(() => undefined);
    return id;
  };
  const poll = async (operation: string): Promise<string> => {
    const { status, state } = await request(operation).catch(() => {
      throw pending();
    });
    if (status === 401 || status === 403) throw problem(denied);
    if (status === 408 || status === 429 || status >= 500) throw pending();
    if (!isOperation(state) || state.path !== operation) throw uncertain();
    if (state.done) return finish(state);
    if (state.error || state.response) throw uncertain();
    await delay(pollIntervalMs, undefined, { signal }).catch(() => {
      throw pending();
    });
    return poll(operation);
  };

  const known = await receipt.read();
  if (known?.robloxId) return known.robloxId;
  if (known && !again) {
    if (!known.operation) throw uncertain();
    return poll(known.operation);
  }

  const body = new FormData();
  body.set(
    "request",
    JSON.stringify({
      assetType: format.type,
      displayName: name,
      description: name,
      creationContext: {
        creator: { [creatorType === "user" ? "userId" : "groupId"]: creatorId },
        expectedPrice: 0,
      },
    }),
  );
  body.set("fileContent", assetBlob(bytes, mime), format.filename);

  await receipt.write({});
  const { status, state } = await request("assets", { method: "POST", body }).catch(
    async (error: unknown) => {
      throw unreachable(error) ? await rejected("Could not reach Roblox.") : uncertain();
    },
  );
  if (status === 401 || status === 403) throw await rejected(denied);
  if (status >= 400 && status < 500 && status !== 408)
    throw await rejected(`Roblox rejected the asset upload (HTTP ${status}).`);
  if (!isOperation(state)) throw uncertain();
  if (state.done) return finish(state);
  if (state.error || state.response) throw uncertain();
  await receipt.write({ operation: state.path }).catch(() => undefined);
  return poll(state.path);
}
