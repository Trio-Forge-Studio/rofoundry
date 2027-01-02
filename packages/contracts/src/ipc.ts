import * as Schema from "effect/Schema";

/** A loopback RPC server and the token its sockets offer. */
export const Endpoint = Schema.Struct({
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
  token: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
});
export type Endpoint = typeof Endpoint.Type;

/** The hub server, and the Windows server that transcribes speech when the hub runs in WSL2. */
export const Connection = Schema.Struct({
  ...Endpoint.fields,
  speech: Schema.optionalKey(Endpoint),
});
export type Connection = typeof Connection.Type;

/** Parts of an open story bundle, read with `Authorization: Bearer <token>`. */
export const STORY_PATH = "/stories";
export const storyUrl = ({ port }: Connection, bundle: string, file: string) =>
  `http://127.0.0.1:${port}${STORY_PATH}/${bundle}/${file}`;

export const ServerInfo = Schema.Struct({
  nodeVersion: Schema.String,
  sqliteVersion: Schema.String,
  dataDirectory: Schema.String,
  databasePath: Schema.String,
  linuxProjects: Schema.optionalKey(Schema.String),
});

export const ProjectId = Schema.String.pipe(Schema.brand("ProjectId"));
export type ProjectId = typeof ProjectId.Type;

export const generationProviders = ["openai", "google", "elevenlabs"] as const;
export const GenerationProvider = Schema.Literals(generationProviders);
export type GenerationProvider = typeof GenerationProvider.Type;
const keyProject = ProjectId.check(Schema.isUUID());
const secret = Schema.String.check(Schema.isPattern(/^[!-~]+$/), Schema.isMaxLength(4096));
export const ApiKeySettings = Schema.Struct({
  projectId: Schema.NullOr(keyProject),
  change: Schema.optionalKey(
    Schema.Struct({
      provider: GenerationProvider,
      apiKey: Schema.NullOr(secret),
    }),
  ),
});
export type ApiKeySettings = typeof ApiKeySettings.Type;
export const ElevenLabsConnection = Schema.Union([
  Schema.Struct({
    action: Schema.Literal("connect"),
    id: Schema.String.check(Schema.isUUID()),
    projectId: Schema.NullOr(keyProject),
  }),
  Schema.Struct({ action: Schema.Literal("cancel"), id: Schema.String.check(Schema.isUUID()) }),
]);
export type ElevenLabsConnection = typeof ElevenLabsConnection.Type;
export type ConnectionResult = { ok: true } | { ok: false; message: string };
export type KeySource = "default" | "override" | "missing";
export type ApiKeyStatus =
  | { ok: true; sources: Record<GenerationProvider, KeySource> }
  | { ok: false };

export const GenerationKeyRequest = Schema.Struct({
  type: Schema.Literal("generation-key"),
  nonce: Schema.String.check(Schema.isUUID()),
  projectId: keyProject,
  provider: GenerationProvider,
});
export const GenerationKeyReply = Schema.Struct({
  type: Schema.Literal("generation-key-result"),
  nonce: Schema.String.check(Schema.isUUID()),
  result: Schema.Union([
    Schema.Struct({ ok: Schema.Literal(true), apiKey: Schema.NullOr(secret) }),
    Schema.Struct({ ok: Schema.Literal(false) }),
  ]),
});

/** The server deleted a project, so the desktop deletes the API keys it saved for it. */
export const ProjectDeleted = Schema.Struct({
  type: Schema.Literal("project-deleted"),
  projectId: keyProject,
});
export type ProjectDeleted = typeof ProjectDeleted.Type;

/**
 * The server asks the desktop to read, save or remove an encrypted cloud token: the session
 * token, or in the `license` slot the license token.
 */
export const CloudSessionRequest = Schema.Struct({
  type: Schema.Literal("cloud-session"),
  nonce: Schema.String.check(Schema.isUUID()),
  origin: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  slot: Schema.optionalKey(Schema.Literal("license")),
  action: Schema.Literals(["read", "write", "remove"]),
  token: Schema.optionalKey(secret),
});
export type CloudSessionRequest = typeof CloudSessionRequest.Type;
export const CloudSessionReply = Schema.Struct({
  type: Schema.Literal("cloud-session-result"),
  nonce: Schema.String.check(Schema.isUUID()),
  result: Schema.Union([
    Schema.Struct({ ok: Schema.Literal(true), token: Schema.NullOr(secret) }),
    Schema.Struct({ ok: Schema.Literal(false) }),
  ]),
});
export type CloudSessionReply = typeof CloudSessionReply.Type;

export const ThreadId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("ThreadId"));
export type ThreadId = typeof ThreadId.Type;

export const TargetId = Schema.String.check(Schema.isPattern(/^[1-9][0-9]{0,18}$/));

/** The Roblox experience that a project works on, and its start place. */
export const RobloxGame = Schema.Struct({
  universeId: TargetId,
  placeId: TargetId,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(255)),
});
export type RobloxGame = typeof RobloxGame.Type;

/**
 * What an Open Cloud key must allow for a game. The names are those of Roblox, without their
 * action, and the actions come in the order of its form.
 */
export const gameKeyScopes = {
  universe: ["read", "write", "publish"],
  "universe.place.luau-execution-session": ["read", "write"],
  asset: ["read", "write"],
} as const;

/** Connects a project to the one game its key covers, reads that game, or forgets the key. */
export const GameConnection = Schema.Struct({
  projectId: keyProject,
  action: Schema.Union([
    Schema.Struct({
      type: Schema.Literal("connect"),
      apiKey: secret,
      /** The games of the other projects. Two projects would overwrite each other's place. */
      taken: Schema.Array(TargetId),
    }),
    Schema.Struct({ type: Schema.Literal("read"), universeId: TargetId }),
    Schema.Struct({ type: Schema.Literal("forget") }),
  ]),
});
export type GameConnection = typeof GameConnection.Type;
export type GameConnectionProblem =
  | { readonly reason: "invalid" | "inactive" | "missingKey" | "offline" | "storage" }
  /** The permissions to add to the key, and whether it must be limited to one game. */
  | { readonly reason: "scopes"; readonly missing: readonly string[]; readonly tooWide: boolean }
  | { readonly reason: "taken"; readonly universeId: string };
export type GameConnectionResult =
  | {
      readonly ok: true;
      readonly game: RobloxGame;
      readonly isPublic: boolean;
      readonly voice: boolean;
    }
  | ({ readonly ok: false } & GameConnectionProblem);

export const PublishTarget = Schema.Literals(["staging", "live"]);
export type PublishTarget = typeof PublishTarget.Type;
export const publicationRequest = {
  target: PublishTarget,
  projectId: ProjectId,
  threadId: ThreadId,
  requestId: Schema.String.check(Schema.isUUID()),
  commit: Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/)),
};

export const AssetCreator = Schema.Struct({
  type: Schema.Literals(["user", "group"]),
  id: TargetId,
});
export type AssetCreator = typeof AssetCreator.Type;

export const PublishInput = Schema.Struct({
  ...publicationRequest,
  universeId: TargetId,
  placeId: TargetId,
  apiKey: Schema.String,
  /** Where the new models and animations of the commit go, when it has some. */
  assets: Schema.optionalKey(
    Schema.Struct({
      creator: AssetCreator,
      /** Whether publishing also shares them with the community. */
      contribute: Schema.Boolean,
      /** Sends a file again after an upload that nobody could confirm. */
      again: Schema.Boolean,
    }),
  ),
});
export type PublishInput = typeof PublishInput.Type;

export const PublishResult = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), version: Schema.Int }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
    /** Roblox may already have a model or an animation, so only the creator can send it again. */
    uncertain: Schema.optionalKey(Schema.Boolean),
  }),
]);
export type PublishResult = typeof PublishResult.Type;

export const PublishCommand = Schema.Struct({
  type: Schema.Literal("publish"),
  nonce: Schema.String,
  input: PublishInput,
});

export const PublishReply = Schema.Struct({
  type: Schema.Literal("result"),
  nonce: Schema.String,
  result: PublishResult,
});

const uploadOwner = {
  creatorType: Schema.Literals(["user", "group"]),
  creatorId: TargetId,
  apiKey: Schema.String.check(Schema.isPattern(/^[!-~]*$/)),
  /** Sends the file again after an upload that nobody could confirm. */
  again: Schema.optionalKey(Schema.Boolean),
};

export const AssetUploadInput = Schema.Struct({
  projectId: ProjectId,
  assetId: Schema.String.check(Schema.isUUID()),
  version: Schema.Int.check(Schema.isGreaterThan(0)),
  sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(96)),
  kind: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  /** Whether accepting this version also shares it with the community. */
  contribute: Schema.Boolean,
  ...uploadOwner,
});
export type AssetUploadInput = typeof AssetUploadInput.Type;

export const AssetUploadResult = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), robloxId: Schema.String }),
  Schema.Struct({
    ok: Schema.Literal(false),
    message: Schema.String,
    /** Roblox may already have the file, so only the creator can decide to send it again. */
    uncertain: Schema.optionalKey(Schema.Boolean),
  }),
]);
export type AssetUploadResult = typeof AssetUploadResult.Type;

export const AssetUploadCommand = Schema.Struct({
  type: Schema.Literal("upload-asset"),
  nonce: Schema.String.check(Schema.isUUID()),
  input: AssetUploadInput,
});

export const AssetUploadReply = Schema.Struct({
  type: Schema.Literal("asset-upload-result"),
  nonce: Schema.String.check(Schema.isUUID()),
  result: AssetUploadResult,
});
