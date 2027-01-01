import {
  ArtSlug,
  type AccountError,
  type CommunityAction,
  CommunityItem,
  CommunityPage,
  type CommunityQuery,
  communityPath,
  type ThreadId,
  type WorktreeKind,
  ThreadError,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { importAnimation } from "../art/Art.ts";
import { problem } from "../threads/Conversation.ts";
import { communityPreview, validateCommunityFile } from "./CommunityFile.ts";
import type { make } from "./Library.ts";
import { saveVfx } from "./VfxFiles.ts";

type Request = (
  path: string,
  input?: CommunityAction | CommunityQuery,
) => Effect.Effect<Response, AccountError>;
type Store = ReturnType<ReturnType<typeof make>["forProject"]>;
const silenceTimeoutMs = 15_000;
const invalid = () => problem("The community library returned an invalid response.");
const decodeItem = Schema.decodeUnknownSync(Schema.fromJsonString(CommunityItem));
const isArtSlug = Schema.is(ArtSlug);

function animationSlug(item: CommunityItem) {
  const slug = item.name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 64)
    .replace(/^-|-$/g, "");
  return isArtSlug(slug) ? slug : "animation-" + item.id.slice(0, 8);
}

export function communityLibrary(request: Request) {
  // An import has its own places, so it never waits behind a grid of previews. Six previews at once
  // would finish a grid little sooner and show its first card later.
  const transfers = { preview: Semaphore.makeUnsafe(4), import: Semaphore.makeUnsafe(2) };
  const send = Effect.fnUntraced(function* (
    path: string,
    input?: CommunityAction | CommunityQuery,
  ) {
    const response = yield* request(communityPath + path, input).pipe(
      Effect.mapError((error) =>
        problem(
          error.reason === "denied"
            ? "Sign in to browse community assets."
            : "The community library is unavailable. Try again when online.",
        ),
      ),
    );
    if (response.status === 401) return yield* problem("Sign in to browse community assets.");
    if (response.status === 403)
      return yield* problem("This account cannot access that community resource.");
    if (response.status === 404 || response.status === 409)
      return yield* problem("This item changed or is no longer available. Refresh the library.");
    if (response.status === 429)
      return yield* problem("Too many community requests. Try again in a minute.");
    if (!response.ok) return yield* problem("The community request failed. Try again.");
    return response;
  });
  const browse = Effect.fn("Community.browse")(function* (query: CommunityQuery) {
    const response = yield* send("/browse", query);
    const json: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: invalid });
    return yield* Schema.decodeUnknownEffect(CommunityPage)(json).pipe(Effect.mapError(invalid));
  });
  const transfer = Effect.fnUntraced(function* (id: string, intent: "preview" | "import") {
    const response = yield* send(
      "/" + encodeURIComponent(id) + (intent === "import" ? "?intent=import" : ""),
    );
    return yield* Effect.tryPromise({
      try: async (signal) => {
        const item = decodeItem(decodeURIComponent(response.headers.get("x-community-item") ?? ""));
        if (
          item.id !== id ||
          response.headers.get("content-type") !== item.mime ||
          Number(response.headers.get("content-length")) !== item.bytes ||
          !response.body
        )
          throw invalid();
        if (item.kind === "vfx" && item.bytes > 128 * 1024) throw invalid();
        const data = Buffer.alloc(item.bytes);
        let offset = 0;
        // A large file can take minutes on a slow connection, so only a silent one is stopped.
        const silence = new AbortController();
        const timer = setTimeout(() => silence.abort(), silenceTimeoutMs);
        const file = new WritableStream<Uint8Array>({
          write(chunk) {
            timer.refresh();
            data.set(chunk, offset);
            offset += chunk.byteLength;
          },
        });
        await response.body
          .pipeTo(file, { signal: AbortSignal.any([signal, silence.signal]) })
          .finally(() => clearTimeout(timer));
        if (offset !== data.length) throw invalid();
        return { item, data };
      },
      catch: (cause) => (cause instanceof ThreadError ? cause : invalid()),
    }).pipe(
      // A rejected file is never read, and nothing else would close its response.
      Effect.onError(() => Effect.sync(() => void response.body?.cancel().catch(() => undefined))),
    );
  });
  const download = (id: string, intent: keyof typeof transfers) =>
    transfers[intent].withPermits(1)(transfer(id, intent));
  const preview = <A>(id: string, read: (item: CommunityItem, data: Buffer) => A) =>
    download(id, "preview").pipe(
      Effect.flatMap(({ item, data }) =>
        Effect.try({
          try: () => read(item, data),
          catch: (cause) => (cause instanceof ThreadError ? cause : invalid()),
        }),
      ),
    );
  return {
    browse,
    action: (input: CommunityAction) =>
      Effect.gen(function* () {
        if (input.action === "approve") yield* preview(input.id, validateCommunityFile);
        yield* send("/action", input);
      }),
    thumbnail: (id: string) =>
      preview(id, (item, data) => {
        if (item.status !== "approved" || item.mime !== "image/png")
          throw problem("Only approved images and icons have agent previews.");
        return communityPreview(item, data).slice("data:image/png;base64,".length);
      }),
    preview: (id: string) =>
      preview(id, (item, data) => {
        validateCommunityFile(item, data);
        return { mime: item.mime, data: data.toString("base64") };
      }),
    importWorktree: (folder: string, id: string, kind: WorktreeKind) =>
      download(id, "import").pipe(
        Effect.flatMap(({ item, data }) =>
          Effect.try({
            try: () => {
              if (item.status !== "approved" || item.kind !== kind) throw invalid();
              validateCommunityFile(item, data);
              return { item, data };
            },
            catch: invalid,
          }),
        ),
        Effect.flatMap(({ item, data }) =>
          kind === "animation"
            ? importAnimation(folder, animationSlug(item), data)
            : saveVfx(folder, data.toString("utf8")),
        ),
      ),
    importApproved: (store: Store, id: string, threadId?: ThreadId) =>
      download(id, "import").pipe(
        Effect.flatMap(({ item, data }) => store.importCommunity(item, data, threadId)),
      ),
  };
}
