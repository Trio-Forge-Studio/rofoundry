import { useMessages } from "./i18n/runtime.ts";
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Check, CircleCheck, CircleAlert, Copy, RefreshCw } from "./icons.tsx";
import { useState } from "react";
import { Anvil } from "./Anvil.tsx";
import {
  installStudioPluginAtom,
  setStudioPanelAtom,
  studioAtom,
  studioPluginAtom,
} from "./atoms.ts";
import { Button } from "./ui/button.tsx";
import {
  SettingsDescription,
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsTitle,
} from "./ui/settings.tsx";
import { Switch } from "./ui/switch.tsx";

export function StudioPluginSettings() {
  const t = useMessages().models;
  const result = useAtomValue(studioPluginAtom);
  const refresh = useAtomRefresh(studioPluginAtom);
  const install = useAtomSet(installStudioPluginAtom, { mode: "promiseExit" });
  const panel = useAtomSet(setStudioPanelAtom, { mode: "promiseExit" });
  const studio = useAtomValue(studioAtom);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const update = async (task: Promise<Exit.Exit<void, unknown>>) => {
    setBusy(true);
    setError("");
    const exit = await task;
    if (Exit.isFailure(exit)) {
      const cause = Cause.squash(exit.cause);
      setError(cause instanceof Error ? cause.message : t.pluginError);
    }
    refresh();
    setBusy(false);
  };
  const plugin = AsyncResult.isSuccess(result) ? result.value : undefined;
  const status = plugin?.status;
  const action =
    status === "missing" || status === "update" || status === "repair" ? t.actions[status] : null;
  const ready = AsyncResult.isSuccess(studio)
    ? studio.value.sessions.filter((s) => s.phase === "ready").length
    : undefined;

  return (
    <SettingsPage>
      <SettingsTitle title={t.installation}>
        <Button
          disabled={busy || result.waiting}
          onClick={() => {
            setError("");
            refresh();
          }}
        >
          <RefreshCw size={14} className={result.waiting ? "animate-spin" : ""} />
          {t.checkAgain}
        </Button>
      </SettingsTitle>
      {error && (
        <p role="alert" className="mb-3 text-danger">
          {error}
        </p>
      )}
      {!plugin ? (
        <p role="status" className="text-muted">
          {AsyncResult.isFailure(result) ? t.pluginReadError : t.checkingInstallation}
        </p>
      ) : (
        <>
          <SettingsGroup>
            <SettingsRow wrap>
              <div className="flex items-center gap-3">
                <Anvil dev={plugin.isDev} size={32} />
                <div>
                  <strong className="font-semibold">
                    Rofoundry{plugin.installedVersion && " v" + plugin.installedVersion}
                  </strong>
                  <div role="status" className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                    {status === "current" ? (
                      <CircleCheck size={14} className="text-success" />
                    ) : (
                      <CircleAlert size={14} className="shrink-0 text-warning" />
                    )}
                    {t.states[plugin.status]}
                  </div>
                </div>
              </div>
              {action && (
                <Button disabled={busy || result.waiting} onClick={() => void update(install())}>
                  {action}
                </Button>
              )}
            </SettingsRow>
            <SettingsRow
              title={t.pluginFile}
              description={<SettingsDescription mono>{plugin.path}</SettingsDescription>}
            >
              <Button
                onClick={async () => {
                  await navigator.clipboard.writeText(plugin.path);
                  setCopied(true);
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? t.copied : t.copyPath}
              </Button>
            </SettingsRow>
          </SettingsGroup>
          <SettingsTitle title={t.studioSessions} className="mt-7">
            {ready !== undefined && (
              <span className="text-sm text-muted">{t.connected(ready)}</span>
            )}
          </SettingsTitle>
          <SettingsGroup>
            <SettingsRow title={t.openPanel}>
              <Switch
                label={t.openPanel}
                checked={plugin.openPanel}
                disabled={busy || result.waiting}
                onCheckedChange={(open) => void update(panel(open))}
              />
            </SettingsRow>
          </SettingsGroup>
        </>
      )}
    </SettingsPage>
  );
}
