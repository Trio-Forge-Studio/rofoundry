import { useMessages } from "./i18n/runtime.ts";
import {
  generationProviders,
  type ApiKeyStatus,
  type GenerationProvider,
  type KeySource,
  type ProjectId,
} from "@rofoundry/contracts/ipc";
import { ArrowUpRight, Check, KeyRound, LoaderCircle } from "./icons.tsx";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import { SettingsGroup, SettingsPage } from "./ui/settings.tsx";

const providers = { openai: "OpenAI", google: "Google Gemini", elevenlabs: "ElevenLabs" };
const changes = new EventTarget();

export function useApiKeyStatus(projectId: ProjectId | null, enabled = true) {
  const [status, setStatus] = useState<ApiKeyStatus>();
  useEffect(() => {
    if (!enabled) return undefined;
    let version = 0;
    function refresh() {
      const current = ++version;
      void window.rofoundry.apiKeySettings({ projectId }).then(
        (result) => {
          if (current === version) setStatus(result);
        },
        () => {
          if (current === version) setStatus({ ok: false });
        },
      );
    }
    refresh();
    changes.addEventListener("change", refresh);
    return () => {
      version++;
      changes.removeEventListener("change", refresh);
    };
  }, [projectId, enabled]);
  return status;
}

function KeyRow({
  provider,
  projectId,
  source,
}: {
  provider: GenerationProvider;
  projectId: ProjectId | null;
  source: KeySource;
}) {
  const t = useMessages().models;
  const name = providers[provider];
  const [mode, setMode] = useState<"edit" | "remove" | "connect" | "idle">("idle");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const connection = useRef<string | null>(null);
  const cancelConnection = useCallback(() => {
    const id = connection.current;
    if (id)
      void window.rofoundry.connectElevenLabs({ action: "cancel", id }).catch(() => undefined);
  }, []);
  useEffect(() => cancelConnection, [cancelConnection]);
  const saved = source === (projectId ? "override" : "default");
  const action = saved ? t.replaceKey : projectId ? t.overrideKey : t.addKey;
  const label =
    source === "missing"
      ? t.missingKey
      : source === "override"
        ? t.projectKey
        : projectId
          ? t.usingDefault
          : t.defaultSaved;
  const close = () => {
    setMode("idle");
    setError("");
  };
  async function connect() {
    if (connection.current) return;
    const id = crypto.randomUUID();
    connection.current = id;
    setSaving(true);
    setError("");
    const result = await window.rofoundry
      .connectElevenLabs({ action: "connect", id, projectId })
      .catch(() => ({
        ok: false as const,
        message: t.connectError,
      }));
    connection.current = null;
    setSaving(false);
    if (result.ok) {
      changes.dispatchEvent(new Event("change"));
      close();
    } else {
      setError(result.message);
    }
  }
  async function save(apiKey: string | null) {
    if (saving) return;
    if (apiKey !== null && !/^[!-~]{1,4096}$/.test(apiKey)) {
      setError(t.invalidKey);
      return;
    }
    setSaving(true);
    const result = await window.rofoundry
      .apiKeySettings({ projectId, change: { provider, apiKey } })
      .catch(() => ({ ok: false }));
    setSaving(false);
    if (!result.ok) {
      setError(t.keyError);
      return;
    }
    close();
    changes.dispatchEvent(new Event("change"));
  }

  return (
    <div className="px-4 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h4 className="font-semibold">{name}</h4>
          <p className="mt-1 text-xs text-muted">{t.keyDescription[provider]}</p>
        </div>
        <span
          className="flex items-center gap-1 text-xs text-muted"
          role="status"
          aria-label={t.keyStatus(name)}
        >
          {source !== "missing" && <Check size={13} />}
          {label}
        </span>
        {mode === "idle" && (
          <div className="flex flex-wrap items-center gap-1">
            {saved && (
              <Button
                variant="ghost"
                aria-label={t.removeKey(name)}
                onClick={() => setMode("remove")}
              >
                {t.remove}
              </Button>
            )}
            <Button aria-label={t.keyAction(action, name)} onClick={() => setMode("edit")}>
              {action}
            </Button>
            {provider === "elevenlabs" && (
              <Button type="button" onClick={() => setMode("connect")}>
                <span>{t.connect}</span>
                <ArrowUpRight size={14} />
              </Button>
            )}
          </div>
        )}
      </div>
      {mode === "connect" && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-muted" role="status">
            {saving ? t.verifyKey : t.approveKey(!!projectId, saved)}
          </p>
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={saving ? cancelConnection : close}>
              {t.cancel}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={saving}
              onClick={() => void connect()}
            >
              {saving && <LoaderCircle className="animate-spin" size={14} />}
              {saving ? t.waiting : t.continueBrowser}
            </Button>
          </div>
        </div>
      )}
      {(mode === "edit" || mode === "remove") && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void save(mode === "remove" ? null : (input.current?.value.trim() ?? ""));
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !saving) {
              event.stopPropagation();
              close();
            }
          }}
        >
          {mode === "edit" ? (
            <Input
              ref={input}
              size="sm"
              autoFocus
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              className="h-8 min-w-40"
              aria-label={t.apiKey(name)}
              disabled={saving}
              placeholder={t.pasteKey(name)}
            />
          ) : (
            <p className="min-w-40 flex-1 text-sm">
              {projectId ? t.removeOverride : t.removeDefault}
            </p>
          )}
          <Button type="button" variant="ghost" disabled={saving} onClick={close}>
            {t.cancel}
          </Button>
          <Button
            type="submit"
            variant={mode === "edit" ? "primary" : "secondary-danger"}
            disabled={saving}
          >
            {saving && <LoaderCircle className="animate-spin" size={14} />}
            {mode === "edit" ? t.saveKey : t.confirmRemoval}
          </Button>
          {error && (
            <p role="alert" className="w-full text-xs text-danger">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export function ApiKeys({ projectId = null }: { projectId?: ProjectId | null }) {
  const t = useMessages().models;
  const status = useApiKeyStatus(projectId);
  const keys = (
    <>
      <div className="mx-4 mb-4">
        <div className="flex items-center gap-2">
          <KeyRound size={16} className="text-muted" />
          <h3 className="text-base font-semibold">{projectId ? t.assetKeys : t.defaultKeys}</h3>
        </div>
        <p className="mt-1 text-sm text-muted">
          {projectId ? t.projectKeysHint : t.defaultKeysHint}
        </p>
      </div>
      <SettingsGroup>
        {!status ? (
          <p className="p-4 text-muted">{t.checkingKeys}</p>
        ) : status.ok ? (
          generationProviders.map((provider) => (
            <KeyRow
              key={provider}
              provider={provider}
              projectId={projectId}
              source={status.sources[provider]}
            />
          ))
        ) : (
          <p className="p-4 text-danger" role="alert">
            {t.readKeysError}
          </p>
        )}
      </SettingsGroup>
    </>
  );
  return projectId ? (
    <section className="mt-7">{keys}</section>
  ) : (
    <SettingsPage narrow>{keys}</SettingsPage>
  );
}
