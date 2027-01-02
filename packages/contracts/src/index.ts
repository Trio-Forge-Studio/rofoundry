import * as Schema from "effect/Schema";
import { Rpc, RpcGroup } from "effect/rpc";

import {
  type Endpoint,
  ProjectId,
  ServerInfo,
  publicationRequest,
  PublishTarget,
  RobloxGame,
  TargetId,
  ThreadId,
} from "./ipc.ts";
import { accountCalls, Licensed } from "./account.ts";
import { providerCalls, ModelId, Provider, ReasoningEffort, TextModel } from "./providers.ts";
import { CommunityAction, CommunityQuery, CommunityPage, WorktreeKind } from "./community.ts";
export * from "./community.ts";
import { StoryBundle, StoryCatalog } from "./stories.ts";
import { VfxEntry } from "./vfx.ts";
import { ArtKind, ArtRow, ArtSlug } from "./art.ts";
export * from "./art.ts";

export * from "./vfx.ts";
import { CleanupDictationInput, SpeechError, SpeechRpcs } from "./speech.ts";
import {
  Asset,
  AssetId,
  AssetName,
  AssetRequest,
  AssetPrompt,
  AssetRef,
  AssetSample,
  AssetSave,
  AssetFile,
} from "./assets.ts";

export {
  Connection,
  Endpoint,
  ProjectId,
  PublishCommand,
  PublishReply,
  ServerInfo,
  STORY_PATH,
  PublishInput,
  PublishResult,
  PublishTarget,
  RobloxGame,
  ThreadId,
} from "./ipc.ts";
export * from "./providers.ts";
export * from "./account.ts";
export { threadMentions, type Mentionable, type ThreadMention } from "./threadMentions.ts";
export { worktreeSlug } from "./worktreeSlug.ts";
export * from "./assets.ts";
export * from "./speech.ts";
export * from "./stories.ts";

export const ProjectEmoji = Schema.String.check(
  Schema.isPattern(/^(?:\p{RGI_Emoji}|[\p{Emoji}&&\p{Extended_Pictographic}])$/v),
);

export const ProjectIcon = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("automatic") }),
  Schema.Struct({ kind: Schema.Literal("emoji"), value: ProjectEmoji }),
  Schema.Struct({
    kind: Schema.Literal("phosphor"),
    name: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,79}$/)),
    color: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^#[a-fA-F0-9]{6}$/))),
  }),
  Schema.Struct({
    kind: Schema.Literal("logo"),
    src: Schema.String.check(
      Schema.isMaxLength(32768),
      Schema.isPattern(
        /^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABA[A-Za-z0-9+/]+={0,2}$/,
      ),
    ),
  }),
]);
export type ProjectIcon = typeof ProjectIcon.Type;

export const Project = Schema.Struct({
  id: ProjectId,
  name: Schema.NonEmptyString,
  icon: ProjectIcon,
  defaultModel: Schema.NullOr(ModelId),
  defaultProvider: Schema.NullOr(Provider),
  defaultEffort: Schema.NullOr(ReasoningEffort),
  folder: Schema.NonEmptyString,
  /** Null until the user connects the project to a game on Roblox. */
  game: Schema.NullOr(RobloxGame),
  /** While true, no agent, Studio or compiler runs for this project. */
  paused: Schema.Boolean,
  createdAt: Schema.String,
});
export type Project = typeof Project.Type;

export function projectModel(project: Project): TextModel | undefined {
  if (!project.defaultModel) return undefined;
  return {
    provider: project.defaultProvider ?? "claude",
    model: project.defaultModel,
    ...(project.defaultEffort && { effort: project.defaultEffort }),
  };
}

export const projectNameLimit = 255;
export const ProjectSettings = Schema.Struct({
  name: Schema.optionalKey(
    Schema.NonEmptyString.check(Schema.isTrimmed(), Schema.isMaxLength(projectNameLimit)),
  ),
  icon: Schema.optionalKey(ProjectIcon),
  defaultModel: Schema.optionalKey(Schema.NullOr(TextModel)),
  game: Schema.optionalKey(Schema.NullOr(RobloxGame)),
});
export type ProjectSettings = typeof ProjectSettings.Type;

export function validGameName(input: string) {
  const name = input.trim();
  return (
    name.length > 0 &&
    name.length <= projectNameLimit &&
    !/[<>:"/\\|?*\p{Cc}]|[.]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(name)
  );
}

export const SetupStep = Schema.Literals(["checking", "copying", "installing", "committing"]);
export type SetupStep = typeof SetupStep.Type;

export const NewProject = Schema.Struct({
  name: Schema.String,
  parentFolder: Schema.String,
});
export type NewProject = typeof NewProject.Type;

export class ProjectError extends Schema.TaggedError<ProjectError>()("ProjectError", {
  reason: Schema.String,
  field: Schema.optionalKey(
    Schema.Literals(["name", "folder", "existing", "repository", "different", "readonly", "copy"]),
  ),
}) {
  override get message() {
    return this.reason;
  }
}

export const PermissionMode = Schema.Literals(["ask", "acceptEdits", "auto", "full"]);
export type PermissionMode = typeof PermissionMode.Type;
export const TurnOptions = Schema.Struct({
  mode: Schema.optionalKey(PermissionMode),
  model: Schema.optionalKey(ModelId),
  effort: Schema.optionalKey(ReasoningEffort),
  fast: Schema.optionalKey(Schema.Boolean),
});
export type TurnOptions = typeof TurnOptions.Type;
export const Thread = Schema.Struct({
  id: ThreadId,
  /** Also true while the thread's project is paused. */
  paused: Schema.optionalKey(Schema.Boolean),
  parentThreadId: Schema.optionalKey(Schema.NullOr(ThreadId)),
  projectId: ProjectId,
  title: Schema.NonEmptyString,
  provider: Provider,
  initialOptions: Schema.optionalKey(Schema.NullOr(TurnOptions)),
  defaultModel: Schema.NullOr(ModelId),
  folder: Schema.NonEmptyString,
  branch: Schema.NonEmptyString,
  baseCommit: Schema.NonEmptyString,
  createdAt: Schema.String,
  /** When its last turn started, or ended once it did. */
  activeAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
export type Thread = typeof Thread.Type;
export const turnImageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
export const maxTurnImages = 8;
/** Keeps the base64 of one image under the 5 MB that the Claude API accepts. */
export const maxTurnImageBytes = 3.5 * 1024 * 1024;
/** The most bytes of the small copy that the timeline shows in place of an image. */
export const maxTurnThumbnailBytes = 128 * 1024;
const imageName = Schema.String.check(Schema.isMaxLength(255));
const base64 = (bytes: number) =>
  Schema.NonEmptyString.check(Schema.isMaxLength(Math.ceil(bytes / 3) * 4));
/** An image as the composer sends it. The server reads its type from the bytes. */
/**
 * The pixel size of an image as its sender states it. The timeline keeps that
 * much room for the image before it loads. The server does not decode images,
 * so it cannot check the size.
 */
const imageSize = {
  width: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }))),
  height: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 }))),
};
export const TurnImageUpload = Schema.Struct({
  name: imageName,
  data: base64(maxTurnImageBytes),
  thumbnail: Schema.optionalKey(base64(maxTurnThumbnailBytes)),
  ...imageSize,
});
export type TurnImageUpload = typeof TurnImageUpload.Type;
/** An image the server stored with a turn, named by the hash of its bytes. */
export const TurnImage = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}\.(?:png|jpg|gif|webp)$/)),
  name: imageName,
  mimeType: Schema.Literals(turnImageTypes),
  ...imageSize,
});
export type TurnImage = typeof TurnImage.Type;
/** Reads the image type from the first bytes, so a wrong label cannot reach a provider. */
export function turnImageType(bytes: Uint8Array): TurnImage["mimeType"] | undefined {
  const starts = (...signature: number[]) => signature.every((byte, at) => bytes[at] === byte);
  const text = String.fromCharCode(...bytes.subarray(0, 12));
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (text.startsWith("GIF87a") || text.startsWith("GIF89a")) return "image/gif";
  if (text.startsWith("RIFF") && text.slice(8, 12) === "WEBP") return "image/webp";
  return undefined;
}
export const maxTurnFiles = 20;
/**
 * A file or folder on the user's computer that a message points the agent to. Nothing is copied:
 * the agent reads it where it is. The server checks the path when the message is sent.
 */
export const TurnFile = Schema.Struct({
  kind: Schema.Literals(["file", "folder"]),
  path: Schema.NonEmptyString.check(Schema.isMaxLength(4096)),
});
export type TurnFile = typeof TurnFile.Type;
export const maxPreviewFolders = 40;
const previewPath = Schema.NonEmptyString.check(Schema.isMaxLength(4096));
/** A file an agent named in a reply, as the viewer shows it. An image comes as a data URL. */
export const FilePreview = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("image"), url: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("text"), text: Schema.String }),
]);
export type FilePreview = typeof FilePreview.Type;
export const TurnInput = Schema.Struct({
  suggestNextPrompt: Schema.optionalKey(Schema.Literal(true)),
  /** Empty when the message holds only images or files. The server refuses an empty message. */
  prompt: Schema.String,
  images: Schema.optionalKey(
    Schema.Array(TurnImageUpload).check(Schema.isMaxLength(maxTurnImages)),
  ),
  files: Schema.optionalKey(Schema.Array(TurnFile).check(Schema.isMaxLength(maxTurnFiles))),
  ...TurnOptions.fields,
});
export type TurnInput = typeof TurnInput.Type;
/** What a message sent during a running turn does: join that turn, or wait for it to end. */
export const FollowUp = Schema.Literals(["steer", "queue"]);
export type FollowUp = typeof FollowUp.Type;
export const QueuedMessage = Schema.Struct({
  id: Schema.String,
  prompt: Schema.String,
  images: Schema.optionalKey(Schema.Array(TurnImage)),
  files: Schema.optionalKey(Schema.Array(TurnFile)),
});
export type QueuedMessage = typeof QueuedMessage.Type;

export const StartThreadInput = Schema.Struct({
  ...TurnInput.fields,
  provider: Provider,
  textModel: Schema.optional(TextModel),
});
export type StartThreadInput = typeof StartThreadInput.Type;
const tokens = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const TurnUsage = Schema.Struct({
  input: tokens,
  cached: tokens,
  written: tokens,
  output: tokens,
  usd: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  /** Milliseconds the model worked during the turn, without the time its tools ran. */
  ms: Schema.optionalKey(tokens),
});
export type TurnUsage = typeof TurnUsage.Type;
export const Message = Schema.Struct({
  id: Schema.String,
  senderThreadId: Schema.optionalKey(ThreadId),
  kind: Schema.Literals(["user", "assistant", "tool", "file", "usage", "error", "notice"]),
  text: Schema.String,
  detail: Schema.optionalKey(Schema.String),
  usage: Schema.optionalKey(TurnUsage),
  images: Schema.optionalKey(Schema.Array(TurnImage)),
  files: Schema.optionalKey(Schema.Array(TurnFile)),
});
export type Message = typeof Message.Type;

export const Permission = Schema.Struct({
  id: Schema.String,
  tool: Schema.String,
  description: Schema.String,
});
export type Permission = typeof Permission.Type;

export const ThreadHistory = Schema.Struct({
  messages: Schema.Array(Message),
  before: Schema.NullOr(Schema.String),
});
export type ThreadHistory = typeof ThreadHistory.Type;

export const UsageSummary = Schema.Struct({
  ...TurnUsage.fields,
  ms: tokens,
  /** Output tokens of the turns that report `ms`. */
  timedOutput: tokens,
  tokenTurns: tokens,
  costTurns: tokens,
});
export type UsageSummary = typeof UsageSummary.Type;
/** What a turn does before its agent works: install the worktree's tools, then start the agent. */
export const TurnStartup = Schema.Literals(["workspace", "agent"]);
export type TurnStartup = typeof TurnStartup.Type;
export const Conversation = Schema.Struct({
  suggestion: Schema.optional(
    Schema.Struct({ turnId: Schema.String, text: Schema.NonEmptyString }),
  ),
  activeToolIds: Schema.Array(Schema.String),
  earlierUsage: Schema.optionalKey(UsageSummary),
  ...ThreadHistory.fields,
  running: Schema.Boolean,
  /** The running turn, or the last one that ran: its first message and its start in epoch ms. */
  turn: Schema.optionalKey(Schema.Struct({ id: Schema.String, startedAt: Schema.Int })),
  startup: Schema.optional(TurnStartup),
  permission: Schema.NullOr(Permission),
  queued: Schema.Array(QueuedMessage),
  /** True while the queued messages wait for the user instead of going out after the turn. */
  queueHeld: Schema.Boolean,
});
export type Conversation = typeof Conversation.Type;
/** `done` and `failed` last until the user sees the thread. */
export const ThreadStatus = Schema.Literals(["working", "waiting", "done", "failed"]);
export type ThreadStatus = typeof ThreadStatus.Type;
export const ThreadAlert = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  title: Schema.String,
  kind: Schema.Literals(["done", "waiting", "failed"]),
});
export type ThreadAlert = typeof ThreadAlert.Type;
export const ThreadState = Schema.Struct({
  status: ThreadStatus,
  /** The tool the agent asks to use while it waits, or used last while it works. */
  tool: Schema.optionalKey(
    Schema.Struct({ name: Schema.String, detail: Schema.optionalKey(Schema.String) }),
  ),
  /** How many files the turn that just ended changed. */
  files: Schema.optionalKey(Schema.Int),
});
export type ThreadState = typeof ThreadState.Type;
export const ThreadActivity = Schema.Struct({
  threads: Schema.Record(ThreadId, ThreadState),
  projects: Schema.Record(
    ProjectId,
    Schema.Struct({
      working: Schema.Int,
      done: Schema.Int,
      waiting: Schema.Int,
      failed: Schema.Int,
    }),
  ),
});
export type ThreadActivity = typeof ThreadActivity.Type;

const ConversationUpdate = Schema.Struct({
  ...Conversation.fields,
  before: Schema.optionalKey(Conversation.fields.before),
  append: Schema.String,
});

export class ThreadError extends Schema.TaggedError<ThreadError>()("ThreadError", {
  reason: Schema.String,
  operation: Schema.optionalKey(Schema.Literals(["checkout", "importImage", "uncertainUpload"])),
}) {
  override get message() {
    return this.reason;
  }
}

export const StudioSession = Schema.Struct({
  memoryBytes: Schema.optionalKey(Schema.Finite),
  threadId: ThreadId,
  phase: Schema.Literals(["queued", "starting", "ready", "unresponsive"]),
  pid: Schema.optionalKey(Schema.Int),
  port: Schema.optionalKey(Schema.Int),
  version: Schema.optionalKey(Schema.String),
});
export type StudioSession = typeof StudioSession.Type;
export const StudioMemoryThresholdGiB = Schema.Finite.check(Schema.isGreaterThan(0));
export const defaultStudioMemoryThresholdGiB = 4.5;
export const StudioState = Schema.Struct({
  sessions: Schema.Array(StudioSession),
  availableBytes: Schema.Finite,
  /** Null when free memory does not limit Studio. */
  memoryThresholdGiB: Schema.NullOr(StudioMemoryThresholdGiB),
  lowMemory: Schema.Boolean,
});
export type StudioState = typeof StudioState.Type;

/** How much of the computer the agents, their tools and their Studios can use. */
export const ResourcePreset = Schema.Literals(["automatic", "economy", "performance"]);
export type ResourcePreset = typeof ResourcePreset.Type;
const resourceUsage = {
  /** The share of the computer's processor time, from 0 to 1. */
  cpu: Schema.Finite,
  memoryBytes: Schema.Finite,
};
export const ResourceState = Schema.Struct({
  computer: Schema.Struct({ ...resourceUsage, totalBytes: Schema.Finite }),
  /** Rofoundry itself, without the threads. */
  app: Schema.Struct(resourceUsage),
  threads: Schema.Array(
    Schema.Struct({
      threadId: ThreadId,
      projectId: ProjectId,
      title: Schema.String,
      ...resourceUsage,
    }),
  ),
});
export type ResourceState = typeof ResourceState.Type;

export const StudioPlugin = Schema.Struct({
  status: Schema.Literals(["missing", "current", "update", "repair", "conflict", "newer"]),
  path: Schema.String,
  installedVersion: Schema.NullOr(Schema.String),
  isDev: Schema.Boolean,
  openPanel: Schema.Boolean,
});
export type StudioPlugin = typeof StudioPlugin.Type;

export class PluginError extends Schema.TaggedError<PluginError>()("PluginError", {
  message: Schema.String,
}) {}

export class TelemetryError extends Schema.TaggedError<TelemetryError>()("TelemetryError", {}) {}

export const ReviewEvidence = Schema.Struct({
  round: Schema.String,
  scenario: Schema.String,
  players: Schema.optionalKey(Schema.Literal(2)),
  film: Schema.optionalKey(
    Schema.Struct({
      durationMs: Schema.Int,
      frames: Schema.Int,
      width: Schema.Int,
      height: Schema.Int,
      player: Schema.Int,
      sha256: Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/)),
    }),
  ),
  device: Schema.optionalKey(Schema.Literals(["phone", "tablet"])),
  profile: Schema.optionalKey(
    Schema.Struct({
      name: Schema.NonEmptyString,
      width: Schema.Int,
      height: Schema.Int,
    }),
  ),
  verdict: Schema.Literals(["PASS", "FAIL", "INCONCLUSIVE"]),
  reasons: Schema.Array(Schema.Struct({ code: Schema.String, message: Schema.String })),
  screenshots: Schema.Array(Schema.String),
  recordedAt: Schema.String,
});
export type ReviewEvidence = typeof ReviewEvidence.Type;
const reviewedBranch = {
  threadId: ThreadId,
  commit: publicationRequest.commit,
  baseCommit: publicationRequest.commit,
  baseBranch: Schema.NonEmptyString,
};
export const BranchReview = Schema.Struct({
  ...reviewedBranch,
  projectId: ProjectId,
  branch: Schema.String,
  diff: Schema.String,
  evidence: Schema.Array(ReviewEvidence),
  canMerge: Schema.Boolean,
  reason: Schema.String,
});
export type BranchReview = typeof BranchReview.Type;

/** A model or an animation of the commit that Roblox does not have yet. */
export const ReviewUpload = Schema.Struct({
  file: ArtSlug,
  kind: ArtKind,
  name: Schema.String,
  /** Whether an earlier version is on Roblox. */
  changed: Schema.Boolean,
  imported: Schema.Boolean,
});
export type ReviewUpload = typeof ReviewUpload.Type;
export const Review = Schema.Struct({
  ...publicationRequest,
  uploads: Schema.Array(ReviewUpload),
  stagedId: Schema.NullOr(Schema.String),
  stagingVersion: Schema.NullOr(Schema.Int),
  evidence: Schema.Array(ReviewEvidence),
  diff: Schema.String,
  universeId: Schema.String,
  placeId: Schema.String,
});
export type Review = typeof Review.Type;
export const Publication = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  threadId: Schema.String,
  target: PublishTarget,
  stagedId: Schema.NullOr(Schema.String),
  artifactSha256: Schema.NullOr(Schema.String),
  acceptedBy: Schema.String,
  universeId: TargetId,
  version: Schema.Int,
  commit: publicationRequest.commit,
  placeId: TargetId,
  acceptedAt: Schema.String,
});
export type Publication = typeof Publication.Type;
export const ReviewStatus = Schema.Struct({
  pending: Schema.NullOr(Review),
  last: Schema.NullOr(Publication),
  history: Schema.Array(Publication),
});
export type ReviewStatus = typeof ReviewStatus.Type;

export const MapAction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("read") }),
  Schema.Struct({ type: Schema.Literal("begin"), name: Schema.String }),
  Schema.Struct({ type: Schema.Literals(["capture", "discard", "apply"]), id: Schema.String }),
]);
export type MapAction = typeof MapAction.Type;
export const MapReview = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  revision: Schema.String,
  path: Schema.String,
  diff: Schema.NullOr(Schema.String),
});
export type MapReview = typeof MapReview.Type;

export const ExchangeQuote = Schema.Struct({
  rate: Schema.Finite.check(Schema.isGreaterThan(0)),
  date: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)),
});
export const ExchangeRates = Schema.Struct({
  quotes: Schema.Record(Schema.String, ExchangeQuote),
  offline: Schema.Boolean,
});
export type ExchangeRates = typeof ExchangeRates.Type;

const thread = { threadId: ThreadId };
const project = { projectId: ProjectId };

export const Hub = RpcGroup.make(
  ...providerCalls,
  Rpc.make("listVfx", {
    payload: thread,
    success: Schema.Array(VfxEntry),
    error: ThreadError,
  }),
  Rpc.make("listArt", {
    payload: thread,
    success: Schema.Array(ArtRow),
    error: ThreadError,
  }),
  Rpc.make("commentArt", {
    payload: { ...thread, file: Schema.String, comment: AssetPrompt },
    error: ThreadError,
  }),
  Rpc.make("artPreview", {
    payload: {
      ...thread,
      file: Schema.String,
      sha256: Schema.String,
    },
    success: Schema.String,
    error: ThreadError,
  }).annotate(Rpc.ParseOptions, { onExcessProperty: "error" }),
  Rpc.make("listStories", {
    payload: thread,
    success: StoryCatalog,
    error: ThreadError,
  }),
  Rpc.make("storyBundle", {
    payload: {
      ...thread,
      story: Schema.NonEmptyString,
      rebuild: Schema.Boolean,
      cachedRevision: Schema.optionalKey(Schema.String),
    },
    stream: true,
    success: StoryBundle,
    error: ThreadError,
  }),
  Rpc.make("storyThumbnail", {
    payload: {
      ...thread,
      story: Schema.NonEmptyString,
      catalogRevision: Schema.optionalKey(Schema.String),
      force: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.String,
    error: ThreadError,
  }),
  Rpc.make("exchangeRates", { success: ExchangeRates }),
  Rpc.make("watchAssets", {
    payload: project,
    stream: true,
    success: Schema.Array(Asset),
    error: ThreadError,
  }),
  Rpc.make("communityBrowse", {
    payload: CommunityQuery.fields,
    success: CommunityPage,
    error: ThreadError,
  }),
  Rpc.make("communityFile", { payload: { id: AssetId }, success: AssetFile, error: ThreadError }),
  Rpc.make("communityAction", { payload: { input: CommunityAction }, error: ThreadError }),
  Rpc.make("communityImportWorktree", {
    payload: { ...project, threadId: ThreadId, id: AssetId, kind: WorktreeKind },
    success: Schema.String,
    error: ThreadError,
  }),
  Rpc.make("communityImport", {
    payload: { ...project, id: AssetId },
    success: Asset,
    error: ThreadError,
  }),
  Rpc.make("generateAssets", {
    payload: { ...project, request: AssetRequest },
    success: Schema.Array(AssetSample),
    error: ThreadError,
  }),
  Rpc.make("importImage", {
    payload: {
      ...project,
      name: AssetName,
      filename: Schema.NonEmptyString.check(Schema.isTrimmed(), Schema.isMaxLength(255)),
      data: Schema.String.check(Schema.isMaxLength(12 * 1024 * 1024)),
      kind: Schema.Literals(["image", "icon", "thumbnail"]),
    },
    success: Asset,
    error: ThreadError,
  }),
  Rpc.make("renameAsset", {
    payload: { ...project, assetId: AssetId, name: AssetName },
    error: ThreadError,
  }),
  Rpc.make("saveAssets", {
    payload: {
      ...project,
      items: Schema.Array(AssetSave).check(Schema.isMinLength(1), Schema.isMaxLength(64)),
    },
    success: Schema.Array(Asset),
    error: ThreadError,
  }),
  Rpc.make("favoriteAsset", {
    payload: { ...project, assetId: AssetId, value: Schema.Boolean },
    error: ThreadError,
  }),
  Rpc.make("acceptAsset", {
    payload: { ...project, ...AssetRef.fields, contribute: Schema.Boolean },
    error: ThreadError,
  }),
  Rpc.make("commentAsset", {
    payload: { ...project, ...AssetRef.fields, comment: AssetPrompt },
    error: ThreadError,
  }),
  Rpc.make("assetFile", {
    payload: { ...project, sampleId: AssetId },
    success: AssetFile,
    error: ThreadError,
  }),
  Rpc.make("watchReview", {
    payload: thread,
    stream: true,
    success: ReviewStatus,
    error: ThreadError,
  }),
  Rpc.make("declineReview", {
    payload: { ...thread, requestId: Schema.String },
    error: ThreadError,
  }),
  Rpc.make("requestReview", {
    payload: { ...thread, target: Schema.optionalKey(PublishTarget) },
    success: Review,
    error: ThreadError,
  }),
  Rpc.make("branchReview", { payload: thread, success: BranchReview, error: ThreadError }),
  Rpc.make("mergeBranch", { payload: reviewedBranch, error: ThreadError }),
  Rpc.make("reviewCapture", {
    payload: {
      ...thread,
      commit: publicationRequest.commit,
      round: Schema.String,
      name: Schema.String,
    },
    success: Schema.String,
    error: ThreadError,
  }),
  Rpc.make("reviewFilm", {
    payload: { ...thread, commit: publicationRequest.commit, round: Schema.String },
    success: Schema.String,
    error: ThreadError,
  }),
  Rpc.make("watchStudio", { stream: true, success: StudioState }),
  Rpc.make("setStudioMemoryThreshold", {
    payload: { memoryThresholdGiB: Schema.NullOr(StudioMemoryThresholdGiB) },
    error: ThreadError,
  }),
  Rpc.make("watchResources", { stream: true, success: ResourceState, error: ThreadError }),
  Rpc.make("resourcePreset", { success: ResourcePreset }),
  Rpc.make("setResourcePreset", { payload: { preset: ResourcePreset }, error: ThreadError }),
  Rpc.make("studioPlugin", { success: StudioPlugin, error: PluginError }),
  Rpc.make("installStudioPlugin", { error: PluginError }),
  Rpc.make("setStudioPanel", { payload: { open: Schema.Boolean }, error: PluginError }),
  Rpc.make("openStudio", {
    payload: thread,
    error: ThreadError,
  }),
  Rpc.make("closeStudio", { payload: thread, error: ThreadError }),
  Rpc.make("listThreads", { payload: project, success: Schema.Array(Thread), error: ThreadError }),
  Rpc.make("createThread", {
    payload: {
      ...project,
      title: Schema.NonEmptyString,
      provider: Schema.optionalKey(Provider),
    },
    success: Thread,
    error: ThreadError,
  }),
  Rpc.make("watchThreads", {
    payload: project,
    success: Schema.Array(Thread),
    stream: true,
    error: ThreadError,
  }),
  Rpc.make("watchThreadAlerts", { stream: true, success: ThreadAlert }),
  Rpc.make("watchThreadActivity", { stream: true, success: ThreadActivity }),
  Rpc.make("startThread", {
    payload: { ...project, ...StartThreadInput.fields },
    success: Thread,
    error: ThreadError,
  }),
  Rpc.make("watchThread", {
    payload: { ...thread, initialHistoryOnly: Schema.optionalKey(Schema.Boolean) },
    success: ConversationUpdate,
    stream: true,
    error: ThreadError,
  }),
  Rpc.make("readHistory", {
    payload: { ...thread, before: Schema.NonEmptyString, all: Schema.Boolean },
    success: ThreadHistory,
    error: ThreadError,
  }),
  Rpc.make("sendMessage", {
    payload: { ...thread, ...TurnInput.fields, followUp: Schema.optionalKey(FollowUp) },
    error: ThreadError,
  }),
  Rpc.make("editQueuedMessage", {
    payload: { ...thread, id: Schema.String, prompt: Schema.NonEmptyString },
    error: ThreadError,
  }),
  Rpc.make("removeQueuedMessage", {
    payload: { ...thread, id: Schema.String },
    error: ThreadError,
  }),
  Rpc.make("sendQueuedMessage", {
    payload: { ...thread, id: Schema.String },
    error: ThreadError,
  }),
  Rpc.make("turnImage", {
    payload: {
      ...thread,
      imageId: TurnImage.fields.id,
      thumbnail: Schema.optionalKey(Schema.Literal(true)),
    },
    // A data URL. The thumbnail of an image stored without one is the image itself.
    success: Schema.String,
    error: ThreadError,
  }),
  Rpc.make("previewFile", {
    payload: {
      ...thread,
      path: previewPath,
      // The folders the reply names. An agent often gives a folder once, then the names in it.
      folders: Schema.Array(previewPath).check(Schema.isMaxLength(maxPreviewFolders)),
    },
    success: FilePreview,
    error: ThreadError,
  }),
  Rpc.make("mapReview", {
    payload: { ...thread, action: MapAction },
    success: Schema.NullOr(Schema.Union([MapReview, Schema.Struct({ warning: Schema.String })])),
    error: ThreadError,
  }),
  Rpc.make("threadChanges", { payload: thread, success: Schema.String, error: ThreadError }),
  Rpc.make("interrupt", { payload: thread, error: ThreadError }),
  /** The user saw how the thread's last turn ended. */
  Rpc.make("markThreadSeen", { payload: thread, error: ThreadError }),
  Rpc.make("pauseThread", { payload: thread, error: ThreadError }),
  Rpc.make("resumeThread", { payload: thread, error: ThreadError }),
  Rpc.make("pauseProject", { payload: project, error: ThreadError }),
  Rpc.make("resumeProject", { payload: project, error: ThreadError }),
  /** Deletes the project's folder and all that the hub stores about it. Returns its threads. */
  Rpc.make("deleteProject", {
    payload: project,
    success: Schema.Array(ThreadId),
    error: ThreadError,
  }),
  Rpc.make("respond", {
    payload: { ...thread, requestId: Schema.String, allow: Schema.Boolean },
    error: ThreadError,
  }),
  Rpc.make("serverInfo", { success: ServerInfo }),
  Rpc.make("telemetrySetting", { success: Schema.Boolean }),
  Rpc.make("setTelemetry", { payload: { enabled: Schema.Boolean }, error: TelemetryError }),
  Rpc.make("openFolder", {
    payload: { folder: Schema.NonEmptyString, replace: Schema.optionalKey(ProjectId) },
    success: Project,
    error: ProjectError,
  }),
  Rpc.make("projectAvailable", { payload: project, success: Schema.Boolean, error: ThreadError }),
  Rpc.make("searchThreads", {
    payload: { ...project, query: Schema.NonEmptyString },
    success: Schema.Array(Schema.Struct({ id: ThreadId, snippet: Schema.String })),
    error: ThreadError,
  }),
  Rpc.make("createProject", {
    payload: NewProject,
    stream: true,
    success: Schema.Union([SetupStep, Project]),
    error: ProjectError,
  }),
  Rpc.make("updateProject", {
    payload: { ...project, settings: ProjectSettings },
    error: ProjectError,
  }),
  Rpc.make("listProjects", { success: Schema.Array(Project) }),
  Rpc.make("cleanupDictation", {
    payload: CleanupDictationInput,
    success: Schema.String,
    error: SpeechError,
  }),
)
  .merge(SpeechRpcs)
  .middleware(Licensed)
  .add(...accountCalls);

export const RPC_PATH = "/rpc";
export const rpcUrl = ({ port }: Endpoint) => `ws://127.0.0.1:${port}${RPC_PATH}`;
