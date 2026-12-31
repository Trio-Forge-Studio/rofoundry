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
import { CircleAlert, CircleCheck, Download, Plus, RotateCcw, X } from "./icons.tsx";
import { type ReactElement, useRef, useState } from "react";
import { KeyRecorder } from "./keybindings/KeyRecorder.tsx";
import { getKeybindingRules } from "./keybindings/store.ts";
import { Warning } from "./keybindings/WhenBuilder.tsx";
import {
  availableOwnCleanupModel,
  availableTextModel,
  recommendedCleanupModel,
  visibleModels,
  type ProviderSettings,
} from "./modelPreferences.ts";
import { ModelSetting } from "./ModelSetting.tsx";
import { setCleanupModel, usePreferences } from "./providerSettings.ts";
import { useProviderNames } from "./providers.ts";
import {
  addDictionaryWords,
  dictionaryWordsAtom,
  maxWordLength,
  maxWords,
  removeDictionaryWord,
} from "./speech/dictionary.ts";
import { pushToTalkKey, setVoicePreferences, voicePreferencesAtom } from "./speech/preferences.ts";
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
import { Button, IconButton } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsTitle,
  SettingsDescription,
} from "./ui/settings.tsx";
import { Switch } from "./ui/switch.tsx";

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
          <Button disabled={pending === "download"} onClick={() => run("download")}>
            <Download size={14} />
            {t.download}
          </Button>
        ),
      }),
      downloading: ({ received: bytes, total }) => {
        const received = Math.min(bytes, total);
        return {
          label: t.downloading,
          detail: t.progress(megabytes(received), megabytes(total)),
          action: (
            <Button disabled={pending === "cancel"} onClick={() => run("cancel")}>
              {t.cancel}
            </Button>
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
                className="h-full w-(--progress) rounded-full bg-ember motion-safe:transition-all"
                style={{ "--progress": (total ? (received / total) * 100 : 0) + "%" }}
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
          <Button disabled={pending === "delete"} onClick={confirmDelete}>
            {t.delete}
          </Button>
        ),
      }),
      failed: ({ message }) => ({
        icon: <CircleAlert size={14} className="shrink-0 text-warning" />,
        label: t.failedDownload(message),
        action: (
          <Button disabled={pending === "download"} onClick={() => run("download")}>
            {t.retry}
          </Button>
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
    <SettingsRow
      wrap
      title={model.name}
      description={
        <SettingsDescription>
          <span className={view.icon && "flex items-center gap-1.5"}>
            {view.icon}
            <span>
              <span role="status">{view.label}</span>
              {view.detail}
            </span>
          </span>
        </SettingsDescription>
      }
    >
      {view.action}
      {view.progress}
      {confirming && download.state === "ready" && (
        <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-line p-3">
          <span className="mr-auto">{t.deleteConfirm}</span>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            {t.cancel}
          </Button>
          <Button variant="secondary-danger" onClick={() => void run("delete")}>
            {t.deleteModel}
          </Button>
        </div>
      )}
      {error && download.state !== "failed" && (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      )}
    </SettingsRow>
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
    <SettingsRow title={t.device} description={detail}>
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
    </SettingsRow>
  );
}

function KeepMicrophone() {
  const t = useMessages().appearance;
  const { keepMicrophoneOpen } = useAtomValue(voicePreferencesAtom);
  return (
    <SettingsRow title={t.keepMicrophone}>
      <Switch
        label={t.keepMicrophone}
        checked={keepMicrophoneOpen}
        onCheckedChange={(on) => {
          setVoicePreferences({ keepMicrophoneOpen: on });
          void holdMicrophone(on).catch(() => undefined);
        }}
      />
    </SettingsRow>
  );
}

function Dictionary() {
  const t = useMessages().appearance;
  const words = useAtomValue(dictionaryWordsAtom);
  const [draft, setDraft] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  return (
    <>
      <SettingsTitle title={t.dictionary} className="mt-7">
        {words.length > 0 && <span className="text-sm text-muted">{t.words(words.length)}</span>}
      </SettingsTitle>
      <SettingsGroup>
        <form
          className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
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
          <Input
            aria-label={t.addWords}
            size="sm"
            className="h-7"
            placeholder={t.placeholder}
            spellCheck={false}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setProblems([]);
            }}
          />
          <Button type="submit" disabled={!draft.trim()}>
            <Plus size={14} />
            {t.add}
          </Button>
          {problems.length > 0 && (
            <p role="alert" className="w-full text-sm text-danger">
              {problems.join(" ")}
            </p>
          )}
        </form>
        {words.length > 0 && (
          <ul aria-label={t.entries} className="flex flex-wrap gap-1.5 px-4 py-3">
            {words.map((word) => (
              <li
                key={word}
                className="flex max-w-full items-center gap-0.5 rounded-md border border-line bg-panel py-0.5 pr-0.5 pl-2 text-sm text-panel-ink"
              >
                <span className="truncate">{word}</span>
                <IconButton
                  size="xs"
                  aria-label={t.remove(word)}
                  title={t.remove(word)}
                  onClick={() => removeDictionaryWord(word)}
                >
                  <X size={12} />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </SettingsGroup>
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

function Cleanup({ openProviders }: { openProviders: () => void }) {
  const t = useMessages().appearance;
  const { cleanup } = useAtomValue(voicePreferencesAtom);
  const prefs = usePreferences();
  const names = useProviderNames();
  const own = availableOwnCleanupModel(prefs);
  const [chosen, choose] = useState(own !== undefined);
  const separate = chosen || own !== undefined;
  const text = modelName(prefs, names, availableTextModel(prefs));
  const useSeparate = (on: boolean) => {
    choose(on);
    setCleanupModel(separateCleanupModel(on, prefs));
  };
  return (
    <>
      <SettingsTitle title={t.cleanup} className="mt-7" />
      <SettingsGroup>
        <SettingsRow title={t.clean} description={t.cleanHint}>
          <Switch
            label={t.clean}
            checked={cleanup}
            onCheckedChange={(on) => setVoicePreferences({ cleanup: on })}
          />
        </SettingsRow>
        <div className={cleanup ? undefined : "opacity-60"}>
          <SettingsRow
            wrap
            title={t.separate}
            description={
              cleanup &&
              !separate &&
              (text ? (
                <SettingsDescription>{t.usingText(text)}</SettingsDescription>
              ) : (
                <SettingsDescription>
                  {t.noText}{" "}
                  <Button type="button" variant="link" size="inline" onClick={openProviders}>
                    {t.chooseProvider}
                  </Button>
                </SettingsDescription>
              ))
            }
          >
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
            <Switch
              label={t.separate}
              checked={separate}
              disabled={!cleanup}
              onCheckedChange={useSeparate}
            />
          </SettingsRow>
        </div>
      </SettingsGroup>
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
    <SettingsRow title={t.holdToTalk}>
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
        <IconButton
          aria-label={commands.reset}
          title={commands.reset}
          disabled={key === defaultPushToTalkKey}
          onClick={() => setVoicePreferences({ pushToTalkKey: undefined })}
        >
          <RotateCcw size={14} />
        </IconButton>
      </div>
    </SettingsRow>
  );
}

export function VoiceSettings({ openProviders }: { openProviders: () => void }) {
  const t = useMessages().appearance;
  const result = useAtomValue(speechStatusAtom);
  return (
    <SettingsPage>
      <SettingsTitle title={t.dictation} />
      {AsyncResult.isSuccess(result) ? (
        <SettingsGroup>
          <ModelRow model={result.value.model} download={result.value.download} />
          {/* Listing the devices installs the speech runtime, which the model download does first. */}
          {result.value.download.state === "ready" && <Device device={result.value.device} />}
          <KeepMicrophone />
          <HoldKey />
        </SettingsGroup>
      ) : (
        <p role="status" className="text-muted">
          {AsyncResult.isFailure(result) ? t.statusError : t.checking}
        </p>
      )}
      <Dictionary />
      <Cleanup openProviders={openProviders} />
    </SettingsPage>
  );
}
