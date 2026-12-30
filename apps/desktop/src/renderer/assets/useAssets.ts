import { registry, messagesAtom } from "../i18n/runtime.ts";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type {
  Asset,
  AssetRef,
  AssetRequest,
  AssetSave,
  CommunityAction,
  CommunityQuery,
  WorktreeKind,
  ProjectId,
  ThreadId,
} from "@rofoundry/contracts";
import type { AssetCreator, UploadInput } from "@rofoundry/contracts/ipc";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Stream from "effect/Stream";
import { useMemo } from "react";
import { runtime, Session } from "../atoms.ts";
import { UncertainUpload } from "./uncertainUpload.ts";

const catalog = Atom.family((projectId: ProjectId) =>
  runtime.atom(Stream.unwrap(Session.useSync(({ client }) => client.watchAssets({ projectId })))),
);
const connection = runtime.atom(Session.useSync(({ client }) => client));

function failure(cause: Cause.Cause<unknown>) {
  const err = Cause.squash(cause);
  return err instanceof Error
    ? err
    : new Error(registry.get(messagesAtom).assets.serviceUnavailable);
}

async function run<A, E>(request: Effect.Effect<A, E>, signal?: AbortSignal) {
  const exit = await Effect.runPromiseExit(request, signal ? { signal } : undefined);
  if (Exit.isFailure(exit)) throw failure(exit.cause);
  return exit.value;
}

async function acceptUpload(input: UploadInput) {
  const reply = await window.rofoundry.acceptAssetUpload(input);
  if (reply.ok) return reply.robloxId;
  throw reply.uncertain ? new UncertainUpload(reply.message) : new Error(reply.message);
}

export function useAssets(projectId: ProjectId) {
  const state = useAtomValue(catalog(projectId));
  const refresh = useAtomRefresh(catalog(projectId));
  const session = useAtomValue(connection);
  const actions = useMemo(() => {
    function rpc() {
      if (!AsyncResult.isSuccess(session))
        throw new Error(registry.get(messagesAtom).assets.serviceWaiting);
      return session.value;
    }
    return {
      importImage: async (file: File, kind: "image" | "icon" | "thumbnail", name: string) => {
        if (file.size > 8 * 1024 * 1024 || !file.size)
          throw new Error(registry.get(messagesAtom).workspace.pngHint);
        return run(
          rpc().importImage({
            filename: file.name.trim() || name,
            projectId,
            kind,
            name,
            data: new Uint8Array(await file.arrayBuffer()).toBase64(),
          }),
        );
      },
      rename: async (assetId: string, name: string) =>
        run(rpc().renameAsset({ projectId, assetId, name })),
      generate: async (request: AssetRequest) => run(rpc().generateAssets({ projectId, request })),
      save: async (items: readonly AssetSave[]) => run(rpc().saveAssets({ projectId, items })),
      favorite: async (assetId: string, value: boolean) =>
        run(rpc().favoriteAsset({ projectId, assetId, value })),
      accept: async (ref: AssetRef, contribute: boolean) =>
        run(rpc().acceptAsset({ projectId, ...ref, contribute })),
      comment: async (ref: AssetRef, comment: string) =>
        run(rpc().commentAsset({ projectId, ...ref, comment })),
      creator: async () => window.rofoundry.assetCreator(projectId),
      community: {
        browse: async (query: CommunityQuery, signal: AbortSignal) =>
          run(rpc().communityBrowse(query), signal),
        file: async (id: string, signal?: AbortSignal) => run(rpc().communityFile({ id }), signal),
        action: async (input: CommunityAction) => run(rpc().communityAction({ input })),
        add: async (id: string) => run(rpc().communityImport({ projectId, id })),
        importWorktree: async (id: string, threadId: ThreadId, kind: WorktreeKind) =>
          run(rpc().communityImportWorktree({ projectId, id, threadId, kind })),
      },
      file: async (sampleId: string, signal?: AbortSignal) =>
        run(rpc().assetFile({ projectId, sampleId }), signal),
      upload: async (
        asset: Asset,
        contribute: boolean,
        creator: AssetCreator,
        apiKey: string,
        again: boolean,
      ) => {
        const { version, sha256 } = asset.revisions[0];
        await acceptUpload({
          projectId,
          assetId: asset.id,
          kind: asset.kind,
          name: asset.name,
          version,
          sha256,
          creatorType: creator.type,
          creatorId: creator.id,
          apiKey,
          again,
          contribute,
        });
      },
      artPreview: async (
        request: {
          threadId: ThreadId;
          file: string;
          sha256: string;
          model?: string;
          modelSha256?: string;
        },
        signal: AbortSignal,
      ) => run(rpc().artPreview(request), signal),
      uploadArt: async (
        art: {
          threadId: ThreadId;
          file: string;
          sha256: string;
          companion?: { file: string; sha256: string };
          contribute?: boolean;
        },
        creator: AssetCreator,
        apiKey: string,
        again: boolean,
      ) =>
        acceptUpload({
          projectId,
          ...art,
          creatorType: creator.type,
          creatorId: creator.id,
          apiKey,
          again,
        }),
      commentArt: async (threadId: ThreadId, file: string, comment: string) =>
        run(rpc().commentArt({ threadId, file, comment })),
    };
  }, [projectId, session]);
  return {
    ...actions,
    refresh,
    assets: AsyncResult.isSuccess(state) ? state.value : [],
    loading: AsyncResult.isInitial(state),
    error: AsyncResult.isFailure(state) ? failure(state.cause).message : "",
  };
}
export type AssetsApi = ReturnType<typeof useAssets>;
