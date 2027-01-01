import { useSyncExternalStore } from "react";
import {
  AgentModels,
  type AgentModelSettings,
  type AssetSourcing,
  type FollowUp,
  type Model,
  type Provider,
  type TextModel,
} from "@rofoundry/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import {
  type Preference,
  ProviderSettings,
  availableTextModel,
  availableOwnCleanupModel,
  defaults,
} from "./modelPreferences.ts";

const key = "provider-settings-v1";
const decode = Schema.decodeOption(Schema.fromJsonString(ProviderSettings));
const access = Schema.encodeSync(AgentModels);
const initial = decode(globalThis.localStorage?.getItem(key) ?? "");
let prefs: ProviderSettings = Option.getOrElse(initial, () => ({
  codex: defaults,
  claude: defaults,
}));
const listeners = new Set<() => void>();
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function save(settings: ProviderSettings) {
  const next = {
    ...settings,
    textModel: availableTextModel(settings),
    cleanupModel: availableOwnCleanupModel(settings),
  };
  localStorage.setItem(key, JSON.stringify(next));
  prefs = next;
  for (const fn of listeners) fn();
}
export function change(id: Provider, patch: Partial<Preference>) {
  save({ ...prefs, [id]: { ...prefs[id], ...patch } });
}
/** Keeps the models a provider listed, so the next launch knows them before it answers again. */
export function saveModels(id: Provider, models: readonly Model[]) {
  if (models.length && JSON.stringify(models) !== JSON.stringify(prefs[id].models))
    change(id, { models });
}
export function setSuggestNextPrompt(suggestNextPrompt: boolean) {
  save({ ...prefs, suggestNextPrompt });
}
export function setFollowUp(followUp: FollowUp) {
  save({ ...prefs, followUp });
}
export function setContinueAfterRestart(continueAfterRestart: boolean) {
  save({ ...prefs, continueAfterRestart });
}
export function setTextModel(textModel: TextModel | undefined) {
  save({ ...prefs, textModel });
}
/** Undefined makes dictation cleanup follow the text model. */
export function setCleanupModel(cleanupModel: TextModel | undefined) {
  save({ ...prefs, cleanupModel });
}
export function setAssetSourcing(assetSourcing: AssetSourcing) {
  save({ ...prefs, assetSourcing });
}
/** The settings as they are now, for code outside React. */
export const providerSettings = () => prefs;
export const usePreferences = () =>
  useSyncExternalStore(
    subscribe,
    () => prefs,
    () => prefs,
  );

export const syncAgentModels = Effect.fn("Session.syncAgentModels")(function* (
  sync: (input: AgentModelSettings) => Effect.Effect<void, Error>,
) {
  const changes = yield* Queue.sliding<void>(1);
  yield* Effect.acquireRelease(
    Effect.sync(() => subscribe(() => Queue.offerUnsafe(changes, undefined))),
    (unsubscribe) => Effect.sync(unsubscribe),
  );
  const update = Effect.suspend(() =>
    sync({
      continueAfterRestart: prefs.continueAfterRestart ?? true,
      assetSourcing: prefs.assetSourcing ?? "hybrid",
      providers: access(prefs),
      textModel: availableTextModel(prefs),
    }),
  );
  yield* update;
  // A change the server never takes waits for the next one, which sends all the settings again.
  const send = update.pipe(
    Effect.retry({ times: 5, schedule: Schedule.exponential("1 second") }),
    Effect.ignore,
  );
  yield* Queue.take(changes).pipe(Effect.andThen(send), Effect.forever, Effect.forkScoped);
});
