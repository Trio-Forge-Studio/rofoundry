import { useMessages } from "./i18n/runtime.ts";
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { defaultStudioMemoryThresholdGiB, StudioMemoryThresholdGiB } from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { RefreshCw } from "./icons.tsx";
import * as Atom from "effect/reactivity/Atom";
import * as Effect from "effect/Effect";
import { useState } from "react";
import {
  engineAtom,
  setStudioMemoryThresholdAtom,
  studioAtom,
  threadActivityAtom,
} from "./atoms.ts";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import {
  SettingsDescription,
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsTitle,
} from "./ui/settings.tsx";
import { Switch } from "./ui/switch.tsx";

const distributions = Atom.make(Effect.promise(() => window.rofoundry.listWsl().catch(() => [])));

function StudioMemorySetting({ saved }: { saved: number | null }) {
  const { models: t, tag } = useMessages();
  const save = useAtomSet(setStudioMemoryThresholdAtom, { mode: "promiseExit" });
  const [draft, setDraft] = useState(String(saved ?? defaultStudioMemoryThresholdGiB));
  const [status, setStatus] = useState<"idle" | "saving" | "failed">("idle");
  const value = Number(draft);
  const valid = Schema.is(StudioMemoryThresholdGiB)(value);
  const disabled = !valid || value === saved || status === "saving";
  const store = async (next: number | null) => {
    setStatus("saving");
    setStatus(Exit.isFailure(await save(next)) ? "failed" : "idle");
  };
  return (
    <form
      className="mt-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) void store(value);
      }}
    >
      <SettingsGroup>
        <SettingsRow title={t.limitStudio}>
          <Switch
            label={t.limitStudio}
            checked={saved !== null}
            disabled={status === "saving"}
            onCheckedChange={(on) => void store(on ? defaultStudioMemoryThresholdGiB : null)}
          />
        </SettingsRow>
        {saved !== null && (
          <SettingsRow
            wrap
            title={t.threshold}
            description={
              <SettingsDescription id="studio-memory-help">
                {t.memoryHelp(defaultStudioMemoryThresholdGiB.toLocaleString(tag))}
              </SettingsDescription>
            }
          >
            <div className="flex items-center gap-2">
              <Input
                aria-label={t.threshold}
                aria-describedby="studio-memory-help"
                aria-invalid={!valid}
                size="sm"
                className="h-8 w-24 flex-none"
                type="number"
                step="any"
                value={draft}
                disabled={status === "saving"}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setStatus("idle");
                }}
              />
              {t.gib}
              <Button type="submit" disabled={disabled}>
                {t.save}
              </Button>
            </div>
          </SettingsRow>
        )}
        {!valid && (
          <p className="px-4 py-2 text-danger" role="alert">
            {t.positiveNumber}
          </p>
        )}
        {status === "failed" && (
          <p className="px-4 py-2 text-danger" role="alert">
            {t.thresholdError}
          </p>
        )}
      </SettingsGroup>
    </form>
  );
}

export function EnvironmentSettings({ creating }: { creating: boolean }) {
  const t = useMessages().models;
  const engine = useAtomValue(engineAtom);
  const studio = useAtomValue(studioAtom);
  const activity = useAtomValue(threadActivityAtom);
  const result = useAtomValue(distributions);
  const distros = AsyncResult.isSuccess(result) ? result.value : undefined;
  const refresh = useAtomRefresh(distributions);
  const [pending, setPending] = useState("");
  const [failure, setFailure] = useState("");
  if (!AsyncResult.isSuccess(engine)) return null;
  const { distro, engineError } = engine.value;
  const loaded = AsyncResult.isSuccess(studio) && AsyncResult.isSuccess(activity);
  const busy =
    loaded &&
    (studio.value.sessions.length > 0 ||
      Object.values(activity.value.threads).some(
        ({ status }) => status === "working" || status === "waiting",
      ));
  const select = async (target: string | null) => {
    setPending(target ?? "Windows");
    setFailure("");
    if (!(await window.rofoundry.switchEngine(target).catch(() => false))) {
      setPending("");
      setFailure(t.switchError);
    }
  };
  return (
    <SettingsPage>
      <SettingsTitle title={t.environment}>
        <Button disabled={!distros || !!pending} onClick={refresh}>
          <RefreshCw size={14} className={!distros ? "animate-spin" : ""} />
          {t.refresh}
        </Button>
      </SettingsTitle>
      <p className="mb-3 text-sm text-muted">{t.switchHint}</p>
      <SettingsGroup>
        {[null, ...new Set([...(distro ? [distro] : []), ...(distros ?? [])])].map((target) => (
          <SettingsRow key={target ?? "native:windows"}>
            <span className="truncate font-medium">{target ? "WSL2 · " + target : "Windows"}</span>
            {target === distro && <span className="ml-auto text-muted">{t.current}</span>}
            {/* After a failed WSL start, Windows runs without being the saved choice. */}
            {(target !== distro || engineError) && (
              <Button
                disabled={!loaded || busy || creating || !!pending}
                onClick={() => void select(target)}
              >
                {t.switchTo(target ?? "Windows")}
              </Button>
            )}
          </SettingsRow>
        ))}
      </SettingsGroup>
      {creating && (
        <p className="mt-4" role="status">
          {t.waitProject}
        </p>
      )}
      {busy && (
        <p className="mt-4" role="status">
          {t.stopAgents}
        </p>
      )}
      {pending && (
        <p className="mt-4" role="status">
          {t.starting(pending)}
        </p>
      )}
      {failure && (
        <p className="mt-4 text-danger" role="alert">
          {failure}
        </p>
      )}
      {AsyncResult.isSuccess(studio) && (
        <StudioMemorySetting
          key={studio.value.memoryThresholdGiB}
          saved={studio.value.memoryThresholdGiB}
        />
      )}
      <details className="mt-6 text-sm text-muted">
        <summary className="cursor-pointer font-medium text-ink">{t.linux}</summary>
        <p className="mt-2">{t.distribution}</p>
        {distros?.length === 0 && (
          <p className="mt-2">
            {t.installDebian} <code>wsl --install -d Debian</code>
            {t.finishSetup}
          </p>
        )}
        <p className="mt-2">{t.debian}</p>
        <code className="mt-1 block select-text break-words text-ink">
          sudo apt install git curl ca-certificates tar xz-utils unzip openssl
        </code>
      </details>
    </SettingsPage>
  );
}
