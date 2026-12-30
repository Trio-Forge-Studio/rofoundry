import { useAtomRefresh } from "@effect/atom-react";
import { isArtProblem, type ArtEntry, type ArtRow, type ThreadId } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";
import { runtime, Session } from "../../atoms.ts";
import { useMessages } from "../../i18n/runtime.ts";
import { message } from "../Review.tsx";
import type { AssetsApi } from "../useAssets.ts";
import { ArtPlayer, type PreviewRequest } from "./ArtPlayer.tsx";
import { ArtReview } from "./ArtReview.tsx";
import { usePolledResult } from "./usePolledResult.ts";

const list = Atom.family((threadId: ThreadId | undefined) =>
  threadId
    ? runtime.atom(Session.use(({ client }) => client.listArt({ threadId })))
    : Atom.make(AsyncResult.success<readonly ArtRow[]>([])),
);
const presets = ["R6", "R15"] as const;
type Choice = { file: string; pairing?: string };

export default function ArtLibrary({
  kind,
  threadId,
  initialFile,
  api,
}: {
  kind: ArtEntry["kind"];
  threadId: ThreadId | undefined;
  initialFile?: string | undefined;
  api: Pick<AssetsApi, "artPreview" | "commentArt">;
}) {
  const t = useMessages();
  const a = t.art;
  const source = list(threadId);
  const result = usePolledResult(source, threadId !== undefined);
  const refresh = useAtomRefresh(source);
  const listed: readonly ArtRow[] = AsyncResult.getOrElse(result, () => []);
  const entries = listed.filter((row): row is ArtEntry => !isArtProblem(row));
  const unreadable = listed.filter(isArtProblem);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const scope = JSON.stringify([threadId, kind]);
  const choice = choices[scope];
  const rows = entries.filter((entry) => entry.kind === kind);
  const file = choice?.file ?? initialFile ?? rows[0]?.file ?? "R6";
  const primary = rows.find((entry) => entry.file === file);
  if (!choice && primary) setChoices({ ...choices, [scope]: { file } });
  const preset =
    choice || !AsyncResult.isInitial(result) ? presets.find((value) => value === file) : undefined;
  const pairing = choice?.pairing;
  const candidates = entries.filter((entry) => entry.kind !== kind);
  const companion = candidates.find((entry) => entry.file === pairing);

  function choose(nextFile: string, nextPairing?: string) {
    setChoices((previous) => ({
      ...previous,
      [scope]: { file: nextFile, ...(nextPairing ? { pairing: nextPairing } : {}) },
    }));
  }

  function incompatibility(entry: ArtEntry) {
    const model = kind === "model" ? (primary ?? preset) : entry;
    const animation = kind === "model" ? entry : primary;
    if (!model || !animation) return "";
    const rig = typeof model === "string" ? model : model.rig;
    if (rig === "Static") return a.staticIncompatible;
    if (rig === animation.rig) return "";
    if (presets.some((value) => value === rig || value === animation.rig))
      return a.rigMismatch(rigLabel(animation.rig), rigLabel(rig));
    const joint =
      typeof model !== "string" && animation.joints.find((name) => !model.joints.includes(name));
    return joint ? a.missingJoint(joint) : a.customMismatch;
  }

  function rigLabel(rig: string) {
    if (rig === "Static") return a.static;
    return presets.some((value) => value === rig) ? rig : a.custom;
  }

  const incompatible = companion ? incompatibility(companion) : pairing ? a.missingPair : "";
  const listError = AsyncResult.isFailure(result)
    ? message(Cause.squash(result.cause), a.loadFailed)
    : "";
  const missing = !primary && !preset && !AsyncResult.isInitial(result) ? a.missingSelection : "";
  const unavailable = listError || incompatible || missing;
  const animation = kind === "animation" ? primary : companion;
  const model = kind === "model" ? primary : companion;
  const target = animation ?? model;
  const jointNames = model?.joints ?? animation?.joints;
  let request: PreviewRequest | undefined;
  if (threadId && !unavailable && (target || preset)) {
    const preview = ({ file: slug, sha256 }: ArtEntry, signal: AbortSignal) =>
      api.artPreview({ threadId, file: slug, sha256 }, signal);
    request = {
      key: JSON.stringify([
        threadId,
        target?.file ?? preset,
        target?.sha256,
        animation && model?.sha256,
      ]),
      name: animation && model ? a.pair(animation.name, model.name) : (target?.name ?? file),
      animated: animation !== undefined,
      ...(animation ? { loop: animation.loop } : {}),
      ...(jointNames ? { joints: jointNames } : {}),
      load: async (signal) => {
        if (animation && model) {
          const [body, motion] = await Promise.all([
            preview(model, signal),
            preview(animation, signal),
          ]);
          return { model: body, motion };
        }
        return target
          ? preview(target, signal)
          : api.artPreview({ threadId, file: preset!, sha256: "" }, signal);
      },
    };
  }

  return (
    <div className="art-library">
      <aside
        className="art-sidebar"
        aria-label={kind === "model" ? a.models : t.assets.filters.animation}
      >
        {AsyncResult.isInitial(result) && <p role="status">{a.loading}</p>}
        {rows.length ? (
          <ul className="art-entries">
            {rows.map((entry) => (
              <li key={entry.file}>
                <button
                  type="button"
                  aria-pressed={entry === primary}
                  onClick={() => {
                    if (entry !== primary) choose(entry.file);
                  }}
                  title={entry.file}
                >
                  <strong>{entry.name}</strong>
                  <span>{rigLabel(entry.rig)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          !AsyncResult.isInitial(result) &&
          !listError && <p>{threadId ? a.empty[kind] : a.noWorktree}</p>
        )}
        {unreadable.map(({ file: slug, error }) => (
          <p key={slug} role="alert" title={error}>
            {a.unreadable(slug)}
          </p>
        ))}
        <div className="art-presets" role="group" aria-label={a.presets}>
          {presets.map((value) => (
            <button
              key={value}
              type="button"
              className="secondary"
              aria-pressed={value === preset}
              onClick={() => {
                if (value !== preset) choose(value);
              }}
            >
              {value}
            </button>
          ))}
        </div>
        {(primary || (kind === "model" && preset)) && (
          <label className="art-companion">
            {kind === "model" ? a.chooseAnimation : a.chooseModel}
            <select value={pairing ?? ""} onChange={(event) => choose(file, event.target.value)}>
              <option value="">
                {kind === "model"
                  ? a.rest
                  : primary?.rig === "R6" || primary?.rig === "R15"
                    ? a.mannequin(primary.rig)
                    : a.defaultModel}
              </option>
              {pairing && !companion && (
                <option value={pairing} disabled>
                  {pairing}
                </option>
              )}
              {candidates.map((entry) => {
                const reason = incompatibility(entry);
                return (
                  <option key={entry.file} value={entry.file} disabled={Boolean(reason)}>
                    {reason ? a.incompatibleOption(entry.name, reason) : entry.name}
                  </option>
                );
              })}
            </select>
          </label>
        )}
      </aside>
      <ArtPlayer
        key={threadId ?? "presets"}
        request={request}
        unavailable={unavailable}
        idle={threadId ? a.loading : a.noWorktree}
        retryList={listError ? refresh : undefined}
      >
        {primary && threadId && (
          <ArtReview
            key={JSON.stringify([primary.kind, primary.file])}
            threadId={threadId}
            entry={primary}
            api={api}
          />
        )}
      </ArtPlayer>
    </div>
  );
}
