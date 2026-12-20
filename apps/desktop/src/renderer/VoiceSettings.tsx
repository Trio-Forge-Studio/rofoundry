import { useMessages, type Messages } from "./i18n/runtime.ts";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type {
  SpeechDevice,
  SpeechDeviceChoice,
  SpeechModel,
  SpeechModelState,
  TextModel,
} from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Match from "effect/Match";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { CircleAlert, CircleCheck, Download, Plus, RotateCcw, X } from "lucide-react";
import { type ReactElement, useRef, useState } from "react";
import { KeyRecorder } from "./keybindings/KeyRecorder.tsx";
import { getKeybindingRules } from "./keybindings/store.ts";
import { Warning } from "./keybindings/WhenBuilder.tsx";
import {
  availableCleanupModel,
  availableOwnCleanupModel,
  availableTextModel,
  recommendedCleanupModel,
  visibleModels,
  type ProviderSettings,
} from "./modelPreferences.ts";
import { ModelSetting } from "./ModelSetting.tsx";
import { Toggle } from "./ProviderControls.tsx";
import { setCleanupModel, usePreferences } from "./providerSettings.ts";
import { useProviderNames } from "./providers.ts";
import {
  addDictionaryWords,
  dictionaryWordsAtom,
  maxWordLength,
  maxWords,
  removeDictionaryWord,
} from "./speech/dictionary.ts";
import {
  pushToTalkKey,
  setVoicePreferences,
  voicePreferencesAtom,
  type IndicatorLook,
  type IndicatorPosition,
} from "./speech/preferences.ts";
import { defaultPushToTalkKey, pushToTalkKeyName, recordedKey } from "./speech/pushToTalkKey.ts";
import {
  cancelSpeechModelDownloadAtom,
  deleteSpeechModelAtom,
  downloadSpeechModelAtom,
  speechDevicesAtom,
  speechStatusAtom,
  warmDictationAtom,
} from "./speech/status.ts";
import { holdMicrophone } from "./speech/capture.ts";
import { Select } from "./ui/select.tsx";

type Action = "download" | "cancel" | "delete";

interface ModelView {
  readonly icon?: ReactElement;
  readonly label: string;
  readonly detail?: string;
  readonly action: ReactElement;
  readonly progress?: ReactElement;
}

function modelView(
  download: SpeechModelState,
  modelBytes: number,
  messages: Messages,
  pending: Action | undefined,
  run: (action: Action) => void,
  confirmDelete: () => void,
): ModelView {
  const t = messages.appearance;
  const megabytes = (bytes: number) => Math.round(bytes / 1_000_000).toLocaleString(messages.tag);
  return Match.value(download).pipe(
    Match.discriminatorsExhaustive("state")({
      missing: () => ({
        label: t.missing,
        detail: t.modelSize(megabytes(modelBytes)),
        action: (
          <button
            className="secondary"
            disabled={pending === "download"}
            onClick={() => run("download")}
          >
            <Download size={14} />
            {t.download}
          </button>
        ),
      }),
      downloading: ({ received: bytes, total }) => {
        const received = Math.min(bytes, total);
        return {
          label: t.downloading,
          detail: t.progress(megabytes(received), megabytes(total)),
          action: (
            <button
              className="secondary"
              disabled={pending === "cancel"}
              onClick={() => run("cancel")}
            >
              {t.cancel}
            </button>
          ),
          progress: (
            <div
              role="progressbar"
              aria-label={t.downloadLabel}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={received}
              className="h-1.5 w-full overflow-hidden rounded-full bg-line"
            >
              <div
                className="h-full rounded-full bg-ember motion-safe:transition-[width]"
                style={{ width: (total ? (received / total) * 100 : 0) + "%" }}
              />
            </div>
          ),
        };
      },
      ready: () => ({
        icon: <CircleCheck size={14} className="shrink-0 text-success" />,
        label: t.ready,
        detail: t.usedSize(megabytes(modelBytes)),
        action: (
          <button className="secondary" disabled={pending === "delete"} onClick={confirmDelete}>
            {t.delete}
          </button>
        ),
      }),
      failed: ({ message }) => ({
        icon: <CircleAlert size={14} className="shrink-0 text-warning" />,
        label: t.failedDownload(message),
        action: (
          <button
            className="secondary"
            disabled={pending === "download"}
            onClick={() => run("download")}
          >
            {t.retry}
          </button>
        ),
      }),
    }),
  );
}

function ModelRow({ model, download }: { model: SpeechModel; download: SpeechModelState }) {
  const messages = useMessages();
  const t = messages.appearance;
  const tasks = {
    download: useAtomSet(downloadSpeechModelAtom, { mode: "promiseExit" }),
    cancel: useAtomSet(cancelSpeechModelDownloadAtom, { mode: "promiseExit" }),
    delete: useAtomSet(deleteSpeechModelAtom, { mode: "promiseExit" }),
  };
  const [pending, setPending] = useState<Action>();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: Action) => {
    setConfirming(false);
    setPending(action);
    setError("");
    const exit = await tasks[action]();
    setPending((current) => (current === action ? undefined : current));
    if (Exit.isFailure(exit)) {
      const cause = Cause.squash(exit.cause);
      setError(cause instanceof Error ? cause.message : t.changeError);
    }
  };
  const view = modelView(
    download,
    model.bytes,
    messages,
    pending,
    (action) => void run(action),
    () => setConfirming(true),
  );
  return (
    <div className="pref-line flex-wrap gap-y-2">
      <div className="min-w-0 flex-1">
        <strong>{model.name}</strong>
        <p className={view.icon && "flex items-center gap-1.5"}>
          {view.icon}
          <span>
            <span role="status">{view.label}</span>
            {view.detail}
          </span>
        </p>
      </div>
      {view.action}
      {view.progress}
      {confirming && download.state === "ready" && (
        <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-line p-3">
          <span className="mr-auto">{t.deleteConfirm}</span>
          <button className="toolbar" onClick={() => setConfirming(false)}>
            {t.cancel}
          </button>
          <button className="secondary text-danger" onClick={() => void run("delete")}>
            {t.deleteModel}
          </button>
        </div>
      )}
      {error && download.state !== "failed" && (
        <p role="alert" className="w-full text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

const kindText = (t: Messages["appearance"], kind: SpeechDeviceChoice["kind"]) =>
  ({ gpu: t.gpuKind, igpu: t.igpuKind, cpu: t.cpuKind })[kind];

function Device({ device }: { device: SpeechDevice | null }) {
  const t = useMessages().appearance;
  const { compute } = useAtomValue(voicePreferencesAtom);
  const listed = useAtomValue(speechDevicesAtom);
  const warm = useAtomSet(warmDictationAtom);
  const choices = AsyncResult.isSuccess(listed) ? listed.value : undefined;
  const chosen =
    choices &&
    (choices.devices.find(({ id }) => id === compute) ??
      choices.devices.find(({ id }) => id === choices.automatic));
  // The engine falls back to the CPU when the chosen graphics card cannot load the model.
  const detail =
    device && device.name !== chosen?.name
      ? device.kind === "gpu"
        ? t.gpu(device.name)
        : t.cpu
      : chosen && kindText(t, chosen.kind);
  return (
    <div className="pref-line">
      <div className="min-w-0">
        <strong>{t.device}</strong>
        {detail && <p>{detail}</p>}
      </div>
      {choices && chosen && (
        <Select
          wide
          label={t.device}
          items={choices.devices.map(({ id, name }) => ({ value: id, label: name }))}
          value={chosen.id}
          onValueChange={(next) => {
            setVoicePreferences({ compute: next });
            warm(next);
          }}
        />
      )}
    </div>
  );
}

function KeepMicrophone() {
  const t = useMessages().appearance;
  const { keepMicrophoneOpen } = useAtomValue(voicePreferencesAtom);
  return (
    <div className="pref-line">
      <strong>{t.keepMicrophone}</strong>
      <Toggle
        label={t.keepMicrophone}
        checked={keepMicrophoneOpen}
        set={(on) => {
          setVoicePreferences({ keepMicrophoneOpen: on });
          void holdMicrophone(on).catch(() => undefined);
        }}
      />
    </div>
  );
}

function Dictionary() {
  const t = useMessages().appearance;
  const words = useAtomValue(dictionaryWordsAtom);
  const [draft, setDraft] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  return (
    <>
      <div className="appearance-heading mt-7">
        <h2>{t.dictionary}</h2>
        {words.length > 0 && <span className="text-sm text-muted">{t.words(words.length)}</span>}
      </div>
      <div className="setting-group">
        <form
          className="pref-line flex-wrap gap-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const { tooLong, overLimit } = addDictionaryWords(draft);
            setDraft([...tooLong, ...overLimit].join(", "));
            setProblems([
              ...(tooLong.length ? [t.tooLong(maxWordLength)] : []),
              ...(overLimit.length ? [t.full(maxWords)] : []),
            ]);
          }}
        >
          <input
            aria-label={t.addWords}
            className="h-7 min-w-0 flex-1 px-2 text-[13px]"
            placeholder={t.placeholder}
            spellCheck={false}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setProblems([]);
            }}
          />
          <button type="submit" className="secondary" disabled={!draft.trim()}>
            <Plus size={14} />
            {t.add}
          </button>
          {problems.length > 0 && (
            <p role="alert" className="w-full text-danger">
              {problems.join(" ")}
            </p>
          )}
        </form>
        {words.length > 0 && (
          <ul aria-label={t.entries} className="flex flex-wrap gap-1.5 px-4 py-3">
            {words.map((word) => (
              <li
                key={word}
                className="flex max-w-full items-center gap-0.5 rounded-md border border-line bg-panel py-0.5 pr-0.5 pl-2 text-[13px] text-panel-ink"
              >
                <span className="truncate">{word}</span>
                <button
                  className="icon size-5"
                  aria-label={t.remove(word)}
                  title={t.remove(word)}
                  onClick={() => removeDictionaryWord(word)}
                >
                  <X size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function modelName(
  prefs: ProviderSettings,
  names: Record<string, string>,
  choice: TextModel | undefined,
) {
  if (!choice) return undefined;
  const model = visibleModels(prefs[choice.provider]).find(({ id }) => id === choice.model);
  return names[choice.provider] + " · " + (model?.name ?? choice.model);
}

/** The model a newly separate cleanup model starts with: the best measured one, else the text model. */
export function separateCleanupModel(on: boolean, prefs: ProviderSettings) {
  return on ? (recommendedCleanupModel(prefs) ?? availableTextModel(prefs)) : undefined;
}

const sameModel = (left: TextModel | undefined, right: TextModel) =>
  left?.provider === right.provider && left.model === right.model && left.effort === right.effort;

function Cleanup({ openProviders }: { openProviders: () => void }) {
  const t = useMessages().appearance;
  const { cleanup } = useAtomValue(voicePreferencesAtom);
  const prefs = usePreferences();
  const names = useProviderNames();
  const own = availableOwnCleanupModel(prefs);
  const [chosen, choose] = useState(own !== undefined);
  const separate = chosen || own !== undefined;
  const text = modelName(prefs, names, availableTextModel(prefs));
  const recommended = recommendedCleanupModel(prefs);
  const suggestion =
    recommended && !sameModel(availableCleanupModel(prefs), recommended)
      ? modelName(prefs, names, recommended) +
        (recommended.effort ? t.effort(t.levels[recommended.effort]) : "")
      : undefined;
  const useSeparate = (on: boolean) => {
    choose(on);
    setCleanupModel(separateCleanupModel(on, prefs));
  };
  return (
    <>
      <div className="appearance-heading mt-7">
        <h2>{t.cleanup}</h2>
      </div>
      <div className="setting-group">
        <div className="pref-line">
          <div>
            <strong>{t.clean}</strong>
            <p>{t.cleanHint}</p>
          </div>
          <Toggle
            label={t.clean}
            checked={cleanup}
            set={(on) => setVoicePreferences({ cleanup: on })}
          />
        </div>
        <div className={"pref-line flex-wrap gap-y-2" + (cleanup ? "" : " opacity-60")}>
          <div className="min-w-0 flex-1 basis-52">
            <strong>{t.separate}</strong>
            {cleanup &&
              !separate &&
              (text ? (
                <p>{t.usingText(text)}</p>
              ) : (
                <p>
                  {t.noText}{" "}
                  <button
                    type="button"
                    className="text-ink underline underline-offset-2"
                    onClick={openProviders}
                  >
                    {t.chooseProvider}
                  </button>
                </p>
              ))}
            {cleanup && suggestion && <p>{t.suggested(suggestion)}</p>}
          </div>
          {separate && (
            <ModelSetting
              scope="cleanup"
              disabled={!cleanup}
              value={own}
              onChange={(model) => {
                setCleanupModel(model);
                if (!model) choose(false);
              }}
            />
          )}
          <Toggle label={t.separate} checked={separate} disabled={!cleanup} set={useSeparate} />
        </div>
      </div>
    </>
  );
}

function Choice<T extends string>({
  label,
  items,
  current,
  choose,
}: {
  label: string;
  items: readonly (readonly [T, string])[];
  current: T;
  choose: (item: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="segment">
      {items.map(([item, name]) => (
        <button
          key={item}
          type="button"
          aria-pressed={item === current}
          onClick={() => choose(item)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function Indicator() {
  const t = useMessages().appearance;
  const looks = [
    ["dashes", t.dashes],
    ["dots", t.dots],
  ] as const satisfies readonly (readonly [IndicatorLook, string])[];

  const positions = [
    ["island", t.island],
    ["composer", t.composer],
  ] as const satisfies readonly (readonly [IndicatorPosition, string])[];

  const { look, position } = useAtomValue(voicePreferencesAtom);
  return (
    <>
      <div className="appearance-heading mt-7">
        <h2>{t.indicator}</h2>
      </div>
      <div className="setting-group">
        <div className="pref-line">
          <strong>{t.style}</strong>
          <Choice
            label={t.indicatorStyle}
            items={looks}
            current={look}
            choose={(next) => setVoicePreferences({ look: next })}
          />
        </div>
        <div className="pref-line">
          <strong>{t.position}</strong>
          <Choice
            label={t.indicatorPosition}
            items={positions}
            current={position}
            choose={(next) => setVoicePreferences({ position: next })}
          />
        </div>
      </div>
    </>
  );
}

/** The key to hold. A press records on release, so that AltGr records Right Alt and not its Left Ctrl. */
function HoldKey() {
  const { appearance: t, commands } = useMessages();
  const key = useAtomValue(voicePreferencesAtom, pushToTalkKey);
  const down = useRef<string[]>([]);
  const [refusal, setRefusal] = useState("");
  const forget = () => {
    down.current = [];
    setRefusal("");
  };
  const read = ({ code, repeat }: KeyboardEvent) => {
    if (!repeat) down.current.push(code);
    return undefined;
  };
  const readUp = () => {
    const recorded = recordedKey(down.current, getKeybindingRules());
    down.current = [];
    if (!recorded) return undefined;
    if ("key" in recorded) return recorded.key;
    setRefusal(
      "taken" in recorded
        ? commands.conflict(recorded.taken.map((command) => commands.labels[command]).toSorted())
        : t.cannotHold,
    );
    return undefined;
  };
  return (
    <div className="pref-line">
      <strong>{t.holdToTalk}</strong>
      <div className="flex items-center gap-1">
        <span role="status" className="sr-only">
          {refusal}
        </span>
        {refusal && <Warning message={refusal} />}
        <KeyRecorder
          parts={[pushToTalkKeyName(key, t)]}
          label={t.holdToTalk}
          prompt={t.pressKey}
          read={read}
          readUp={readUp}
          onRecord={(code) => {
            forget();
            setVoicePreferences({
              pushToTalkKey: code === defaultPushToTalkKey ? undefined : code,
            });
          }}
          onCancel={forget}
        />
        <button
          className="icon"
          aria-label={commands.reset}
          title={commands.reset}
          disabled={key === defaultPushToTalkKey}
          onClick={() => setVoicePreferences({ pushToTalkKey: undefined })}
        >
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  );
}

export function VoiceSettings({ openProviders }: { openProviders: () => void }) {
  const t = useMessages().appearance;
  const result = useAtomValue(speechStatusAtom);
  return (
    <div className="pref-content">
      <div className="appearance-heading">
        <h2>{t.dictation}</h2>
      </div>
      {AsyncResult.isSuccess(result) ? (
        <div className="setting-group">
          <ModelRow model={result.value.model} download={result.value.download} />
          {/* Listing the devices installs the speech runtime, which the model download does first. */}
          {result.value.download.state === "ready" && <Device device={result.value.device} />}
          <KeepMicrophone />
          <HoldKey />
        </div>
      ) : (
        <p role="status" className="text-muted">
          {AsyncResult.isFailure(result) ? t.statusError : t.checking}
        </p>
      )}
      <Dictionary />
      <Cleanup openProviders={openProviders} />
      <Indicator />
    </div>
  );
}
