import { useMessages, type Messages, useLanguage, setLanguage } from "./i18n/runtime.ts";
import { locales, type Language } from "./i18n/locales.ts";
import { Dialog } from "@base-ui/react/dialog";
import { ProviderModels } from "./ProviderModels.tsx";
import { useAtom, useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { ProjectPreferences } from "./ProjectPreferences.tsx";
import { ApiKeys } from "./ApiKeys.tsx";
import {
  type AssetSourcing,
  type FollowUp,
  type Project,
  type ProjectId,
  type Provider,
} from "@rofoundry/contracts";
import { setAssetSourcing } from "./providerSettings.ts";
import { defaultFollowUp } from "./followUp.ts";
import { type Preference, availableTextModel } from "./modelPreferences.ts";
import { ModelSetting } from "./ModelSetting.tsx";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  ArrowDown,
  Boxes,
  Keyboard,
  KeyRound,
  FolderClosed,
  Info,
  LoaderCircle,
  Mic,
  RefreshCw,
  Settings2,
  Search,
  type InterfaceIcon,
  Palette,
  Terminal,
  Plug,
  UserRound,
} from "./icons.tsx";
import { useEffect, useState, useRef } from "react";
import { Select } from "./ui/select.tsx";
import { trackLocked, type UpdateTrack, type UpdateState } from "../shared/updates.ts";
import { appInfoAtom, updateAtom, telemetrySettingAtom, setTelemetryAtom } from "./atoms.ts";
import {
  displayName,
  accountChanged,
  change,
  ids,
  loginAtom,
  names,
  setContinueAfterRestart,
  setFollowUp,
  setSuggestNextPrompt,
  setTextModel,
  useProviderAtom,
  logoutAtom,
  usePreferences,
} from "./providers.ts";

import { Usage } from "./Usage.tsx";

import { ProviderMark } from "./ProviderControls.tsx";
import { InstallProvider } from "./InstallProvider.tsx";
import { StudioPluginSettings } from "./StudioPluginSettings.tsx";
import { EnvironmentSettings } from "./EnvironmentSettings.tsx";
import { KeyboardSettings } from "./keybindings/KeyboardSettings.tsx";
import { AppearanceSettings } from "./AppearanceSettings.tsx";
import { VoiceSettings } from "./VoiceSettings.tsx";
import { AccountAvatar, AccountSettings, useAccountUser } from "./Account.tsx";
import { useAppearanceSaveError } from "./appearance.ts";
import { clearBadge, defaultNotifications, notificationSettings } from "./alerts.ts";
import { contributionsDisabled } from "./assets/contributions.ts";
import { Button, IconButton, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Backdrop, DialogClose, DialogPopup } from "./ui/dialog.tsx";
import { Input } from "./ui/input.tsx";
import { Row } from "./ui/row.tsx";
import {
  SettingsDescription,
  SettingsGroup,
  SettingsHeader,
  SettingsPage,
  SettingsRow,
  SettingsTitle,
} from "./ui/settings.tsx";
import { Switch } from "./ui/switch.tsx";

type Page = keyof Messages["settings"]["pages"];
type SettingsPage = Exclude<Page, "Usage">;

function searchText(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function settingsGroups(
  { settings: t, appearance: a, models, projects, commands }: Messages,
  query: string,
) {
  const term = searchText(query.trim());
  const entry = (id: SettingsPage, Icon: InterfaceIcon, ...terms: string[]) => ({
    id,
    Icon,
    title: t.pages[id],
    match: term && [t.pages[id], ...terms].find((value) => searchText(value).includes(term)),
  });
  const groups = [
    {
      label: "",
      items: [
        entry(
          "General",
          Settings2,
          t.notifications,
          t.chime,
          t.desktop,
          t.general.language,
          t.privacyTitle,
          t.disableContributions,
          t.diagnostics,
          t.share,
        ),
        entry(
          "Appearance",
          Palette,
          a.scheme,
          a.light,
          a.dark,
          a.themes,
          a.interface,
          a.contrast,
          a.opacity,
          a.width,
          a.spacing,
          a.branch,
          a.typography,
          a.fontSize,
          a.monoSize,
          a.wrap,
        ),
        entry("Keyboard", Keyboard, commands.searchShortcuts),
        entry(
          "Voice",
          Mic,
          a.dictation,
          a.dictionary,
          a.clean,
          a.cleanupModel,
          a.downloadLabel,
          a.device,
          a.holdToTalk,
          a.shortcut,
        ),
      ],
    },
    {
      label: t.agents,
      items: [
        entry(
          "Providers",
          Boxes,
          t.textModel,
          t.assetSourcing,
          ...Object.values(t.sourcingOptions),
          t.models,
          t.suggest,
          t.followUp,
          t.followUpSteer,
          t.followUpQueue,
          t.resume,
          t.account,
          t.usage,
          t.signIn,
          "Claude",
          "Codex",
        ),
        entry("Connectors", KeyRound, models.defaultKeys, "OpenAI", "ElevenLabs"),
      ],
    },
    {
      label: t.workspace,
      items: [
        entry(
          "Projects",
          FolderClosed,
          projects.name,
          projects.icon,
          projects.model,
          models.assetKeys,
          projects.deletion.action,
        ),
        entry(
          "Environment",
          Terminal,
          models.threshold,
          models.environment,
          models.linux,
          "WSL2",
          "Windows",
        ),
        entry("Studio Plugin", Plug, models.openPanel, models.installation, models.pluginFile),
      ],
    },
    {
      label: "",
      items: [
        entry(
          "Account",
          UserRound,
          t.accountPage.heading,
          t.accountPage.signIn,
          t.accountPage.signOut,
        ),
        entry("About", Info, t.version, t.track, t.check, t.stable, t.canary),
      ],
    },
  ];
  if (!term) return groups;
  return groups
    .map(({ label, items }) => ({
      label,
      items: items.filter(({ match }) => match || searchText(label).includes(term)),
    }))
    .filter((group) => group.items.length);
}

const initialPages = {
  settings: "General",
  usage: "Usage",
  projectSettings: "Projects",
  voice: "Voice",
  providers: "Providers",
} as const satisfies Record<string, Page>;

export function Preferences({
  creating,
  projects,
  active,
  initial,
  dismiss,
  deleteProject,
}: {
  creating: boolean;
  projects: readonly Project[];
  active: ProjectId | undefined;
  initial: keyof typeof initialPages;
  dismiss: () => void;
  deleteProject: (id: ProjectId) => void;
}) {
  const messages = useMessages();
  const t = messages.settings;
  const [page, setPage] = useState<Page>(initialPages[initial]);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const groups = settingsGroups(messages, query);
  const popup = useRef<HTMLDivElement>(null);
  const openPage = (item: SettingsPage) => {
    setPage(item);
    setQuery("");
  };

  const saveError = useAppearanceSaveError();
  const user = useAccountUser();
  const [selected, select] = useState<Provider>("codex");
  return (
    <Dialog.Root
      open
      onOpenChange={(open, details) => {
        if (details.reason === "escape-key" && query) {
          details.cancel();
          setQuery("");
          return;
        }
        if (!open) dismiss();
      }}
    >
      <Dialog.Portal>
        <Backdrop />
        <DialogPopup
          size="custom"
          surface={page === "Usage" ? "glass" : "solid"}
          className={
            page === "Usage"
              ? "h-[min(800px,calc(100vh-88px))] w-[min(1180px,calc(100vw-64px))]"
              : "top-[44px] bottom-[16px] my-auto h-[min(960px,calc(100vh-60px))] w-[min(1320px,calc(100vw-clamp(32px,5vw,80px)))] translate-y-0"
          }
          ref={popup}
          initialFocus={page === "Usage" ? false : popup}
          onKeyDown={(event) => {
            if (
              event.key === "/" &&
              !event.defaultPrevented &&
              !event.nativeEvent.isComposing &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.altKey &&
              event.target instanceof Element &&
              event.currentTarget.contains(event.target) &&
              !event.target.closest(
                'input,textarea,select,[contenteditable],[data-keybinding-capture],[aria-expanded="true"],[role="combobox"]',
              ) &&
              search.current
            ) {
              event.preventDefault();
              search.current.focus();
            }
          }}
        >
          <Dialog.Title className="sr-only">
            {page === "Usage" ? t.pages.Usage : t.title}
          </Dialog.Title>
          {page === "Usage" ? (
            <Usage />
          ) : (
            <>
              <aside className="flex w-[clamp(12.5rem,21vw,14.75rem)] shrink-0 flex-col border-r border-sidebar-line bg-sidebar text-sidebar-ink">
                <div className="relative mx-2 my-2 flex h-8 shrink-0 items-center text-sidebar-muted focus-within:text-sidebar-ink">
                  <Search className="pointer-events-none absolute left-2" size={16} />
                  <Input
                    ref={search}
                    variant="sidebar"
                    type="search"
                    aria-label={t.searchSettings}
                    aria-keyshortcuts="/"
                    placeholder={t.search}
                    className="h-full"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      const first = groups[0]?.items[0];
                      if (
                        event.key === "Enter" &&
                        !event.nativeEvent.isComposing &&
                        query.trim() &&
                        first
                      )
                        openPage(first.id);
                    }}
                  />
                  {!query && (
                    <kbd
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 grid size-5 place-items-center border-0 bg-selection p-0 text-xs"
                    >
                      /
                    </kbd>
                  )}
                </div>
                <nav
                  className="min-h-0 flex-1 scroll-pb-6 space-y-5 overflow-y-auto px-2 pb-6 scrollbar-none"
                  aria-label={t.title}
                >
                  {groups.map(({ label, items }) => (
                    <div className="space-y-1" key={label || items[0]?.id}>
                      {label && (
                        <h3 className="px-2.5 pb-1 text-xs font-semibold text-sidebar-muted">
                          {label}
                        </h3>
                      )}
                      {items.map(({ id, Icon, title, match }) => (
                        <Row
                          type="button"
                          variant="sidebar"
                          aria-current={page === id ? "page" : undefined}
                          key={id}
                          data-page={id}
                          onClick={() => openPage(id)}
                        >
                          <Icon className="shrink-0" size={16} />
                          <span className="min-w-0">
                            {title}
                            {match && match !== title && (
                              <span className="block truncate text-xs font-normal">{match}</span>
                            )}
                          </span>
                        </Row>
                      ))}
                    </div>
                  ))}
                  {!groups.length && (
                    <p role="status" className="px-2.5 py-2 text-sidebar-muted">
                      {t.noResults}
                    </p>
                  )}
                </nav>
                <div className="relative shrink-0 px-2 pb-3 pt-1 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-sidebar">
                  <Row
                    type="button"
                    variant="sidebar"
                    aria-label={t.accountPage.open}
                    onClick={() => openPage("Account")}
                  >
                    <AccountAvatar name={user?.name ?? null} />
                    <span className="min-w-0 truncate">
                      {user ? user.name : t.accountPage.signIn}
                    </span>
                  </Row>
                </div>
              </aside>
              <section className="flex min-w-0 flex-1 flex-col">
                <SettingsHeader>
                  <span className="text-muted">{t.title}</span>
                  <span className="text-muted" aria-hidden="true">
                    /
                  </span>
                  <strong className="mr-auto font-semibold">{t.pages[page]}</strong>
                  <DialogClose label={t.close} />
                </SettingsHeader>
                {saveError && (
                  <p role="alert" className="px-5 py-2 text-danger">
                    {t.appearanceError}
                  </p>
                )}
                <div className="min-h-0 flex-1 overflow-y-auto" key={page}>
                  {page === "General" ? (
                    <General />
                  ) : page === "Appearance" ? (
                    <AppearanceSettings />
                  ) : page === "Keyboard" ? (
                    <KeyboardSettings />
                  ) : page === "Voice" ? (
                    <VoiceSettings openProviders={() => openPage("Providers")} />
                  ) : page === "Providers" ? (
                    <Providers selected={selected} select={select} />
                  ) : page === "Projects" ? (
                    <ProjectPreferences
                      projects={projects}
                      active={active}
                      deleteProject={deleteProject}
                    />
                  ) : page === "Connectors" ? (
                    <ApiKeys />
                  ) : page === "Environment" ? (
                    <EnvironmentSettings creating={creating} />
                  ) : page === "Studio Plugin" ? (
                    <StudioPluginSettings />
                  ) : page === "Account" ? (
                    <AccountSettings />
                  ) : (
                    <About />
                  )}
                </div>
              </section>
            </>
          )}
        </DialogPopup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function General() {
  const t = useMessages().settings.general;
  const language = useLanguage();
  return (
    <SettingsPage>
      <NotificationSettings />
      <SettingsGroup className="my-7">
        <SettingsRow title={t.language}>
          <Select<Language>
            label={t.language}
            value={language}
            items={[
              { value: "system", label: t.system },
              { value: "en", label: locales.en.label },
              { value: "fr", label: locales.fr.label },
            ]}
            onValueChange={setLanguage}
          />
        </SettingsRow>
      </SettingsGroup>
      <Privacy />
    </SettingsPage>
  );
}

function NotificationSettings() {
  const t = useMessages().settings;
  const [settings = defaultNotifications, setSettings] = useAtom(notificationSettings);
  return (
    <section>
      <SettingsTitle title={t.notifications} className="mx-4" />
      <SettingsGroup>
        <SettingsRow title={t.chime} description={t.chimeHint}>
          <Switch
            label={t.chime}
            checked={settings.chime}
            onCheckedChange={(enabled) => setSettings({ ...settings, chime: enabled })}
          />
        </SettingsRow>
        <SettingsRow title={t.desktop} description={t.desktopHint}>
          <Switch
            label={t.desktop}
            checked={settings.desktop}
            onCheckedChange={(desktop) => {
              setSettings({ ...settings, desktop });
              if (!desktop) clearBadge();
            }}
          />
        </SettingsRow>
      </SettingsGroup>
    </section>
  );
}

function Privacy() {
  const t = useMessages().settings;
  const [disabled = false, setDisabled] = useAtom(contributionsDisabled);
  const setting = useAtomValue(telemetrySettingAtom);
  const refresh = useAtomRefresh(telemetrySettingAtom);
  const save = useAtomSet(setTelemetryAtom, { mode: "promiseExit" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const setSharing = async (enabled: boolean) => {
    setBusy(true);
    setError("");
    const result = await save(enabled);
    if (Exit.isFailure(result)) setError(enabled ? t.enableError : t.saveError);
    refresh();
    setBusy(false);
  };
  return (
    <section>
      <SettingsTitle title={t.privacyTitle} className="mx-4" />
      <SettingsGroup>
        <SettingsRow title={t.disableContributions} description={t.contributionsHint}>
          <Switch label={t.disableContributions} checked={disabled} onCheckedChange={setDisabled} />
        </SettingsRow>
        <SettingsRow
          title={t.share}
          description={
            <details className="mt-0.5 text-sm text-muted">
              <summary className="cursor-pointer hover:text-ink">{t.sharedData}</summary>
              <p className="mt-0.5">{t.data}</p>
              <p className="mt-0.5">{t.privacy}</p>
            </details>
          }
        >
          {AsyncResult.isSuccess(setting) && (
            <Switch
              label={t.share}
              checked={setting.value}
              disabled={busy || setting.waiting}
              onCheckedChange={setSharing}
            />
          )}
        </SettingsRow>
      </SettingsGroup>
      {AsyncResult.isFailure(setting) && (
        <p role="alert" className="mt-3 text-danger">
          {t.loadError}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
function Providers({ selected, select }: { selected: Provider; select: (id: Provider) => void }) {
  const t = useMessages().settings;
  const prefs = usePreferences();
  const sourcing = prefs.assetSourcing ?? "hybrid";
  return (
    <SettingsPage dense className="flex h-full flex-col">
      <SettingsGroup className="mb-3">
        <SettingsRow wrap title={t.textModel} description={t.textHint}>
          <ModelSetting scope="text" value={availableTextModel(prefs)} onChange={setTextModel} />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup className="mb-3">
        <SettingsRow
          wrap
          title={t.assetSourcing}
          description={
            <SettingsDescription aria-live="polite">
              {t.sourcingHints[sourcing]} {t.manualCreation}
            </SettingsDescription>
          }
        >
          <Select<AssetSourcing>
            label={t.assetSourcing}
            value={sourcing}
            items={[
              { value: "catalog", label: t.sourcingOptions.catalog },
              { value: "hybrid", label: t.sourcingOptions.hybrid },
              { value: "generate", label: t.sourcingOptions.generate },
            ]}
            onValueChange={setAssetSourcing}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup className="mb-3">
        <SettingsRow title={t.suggest} description={t.suggestHint}>
          <Switch
            label={t.suggest}
            checked={prefs.suggestNextPrompt ?? false}
            onCheckedChange={setSuggestNextPrompt}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup className="mb-3">
        <SettingsRow title={t.followUp}>
          <Select<FollowUp>
            label={t.followUp}
            value={prefs.followUp ?? defaultFollowUp}
            items={[
              { value: "steer", label: t.followUpSteer },
              { value: "queue", label: t.followUpQueue },
            ]}
            onValueChange={setFollowUp}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup className="mb-3">
        <SettingsRow title={t.resume} description={t.resumeHint}>
          <Switch
            label={t.resume}
            checked={prefs.continueAfterRestart ?? true}
            onCheckedChange={setContinueAfterRestart}
          />
        </SettingsRow>
      </SettingsGroup>
      <div className="grid min-h-80 flex-1 grid-cols-[minmax(202px,32%)_minmax(0,1fr)] grid-rows-1 overflow-hidden rounded-2xl border border-line bg-panel/45">
        <div className="overflow-y-auto border-r border-line">
          {ids.map((id) => (
            <div
              key={id}
              className={cn(
                "flex items-center gap-2 border-b border-line pr-4",
                selected === id ? "bg-raised" : "hover:bg-panel",
              )}
            >
              <Pressable
                className="flex min-w-0 flex-1 items-start gap-2.5 py-4 pl-4 text-left"
                aria-pressed={selected === id}
                onClick={() => select(id)}
              >
                <ProviderMark id={id} size={17} />
                <div className="min-w-0">
                  {prefs[id].enabled ? (
                    <Status id={id} />
                  ) : (
                    <>
                      <h3 className="truncate font-semibold">{displayName(id, prefs[id])}</h3>
                      <span className="text-xs text-muted">{t.disabled}</span>
                    </>
                  )}
                </div>
              </Pressable>
              <Switch
                label={t.enableName(names[id])}
                checked={prefs[id].enabled}
                onCheckedChange={(enabled) => change(id, { enabled })}
              />
            </div>
          ))}
        </div>
        {prefs[selected].enabled ? (
          <ProviderDetail key={selected} id={selected} pref={prefs[selected]} />
        ) : (
          <div className="grid place-content-center justify-items-center gap-3 p-5">
            <ProviderMark id={selected} />
            <strong className="font-semibold">{t.disabledName(names[selected])}</strong>
            <Button onClick={() => change(selected, { enabled: true })}>{t.enable}</Button>
          </div>
        )}
      </div>
    </SettingsPage>
  );
}
function Status({ id }: { id: Provider }) {
  const t = useMessages().settings;
  const pref = usePreferences()[id];
  const result = useAtomValue(useProviderAtom(id, pref.usage));
  const info = AsyncResult.isSuccess(result) ? result.value : null;
  useEffect(() => {
    if (info?.models.length && JSON.stringify(info.models) !== JSON.stringify(pref.models))
      change(id, { models: info.models });
  }, [info, pref.models, id]);
  return (
    <>
      <h3 className="truncate font-semibold">{displayName(id, pref)}</h3>
      <p role="status" className="mt-0.5 text-xs leading-4.5 text-muted">
        {info?.status === "connected"
          ? [t.connected, info.plan].filter(Boolean).join(" · ")
          : info?.status === "signedOut"
            ? t.signedOut
            : info?.status === "notInstalled"
              ? t.notInstalled
              : AsyncResult.isInitial(result)
                ? t.checking
                : t.unavailable}
      </p>
    </>
  );
}

function ProviderDetail({ id, pref }: { id: Provider; pref: Preference }) {
  const t = useMessages().settings;
  const app = useAtomValue(appInfoAtom);
  const distro = AsyncResult.isSuccess(app) ? app.value.distro : null;
  const account = useProviderAtom(id, pref.usage);
  const result = useAtomValue(account);
  const refresh = useAtomRefresh(account);
  const login = useAtomSet(loginAtom(id), { mode: "promiseExit" });
  const logout = useAtomSet(logoutAtom(id), { mode: "promiseExit" });
  const filter = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"login" | "logout">();
  const [confirm, setConfirm] = useState<"login" | "logout">();
  const [error, setError] = useState("");
  const info = AsyncResult.isSuccess(result) ? result.value : null;
  const connected = info?.status === "connected";
  const loading = result.waiting || AsyncResult.isInitial(result);
  const accountAction = async (action: "login" | "logout") => {
    setBusy(action);
    setConfirm(undefined);
    setError("");
    const done = await (action === "login" ? login() : logout());
    if (Exit.isFailure(done)) setError(action === "login" ? t.signInError : t.signOutError);
    setBusy(undefined);
    if (Exit.isSuccess(done)) accountChanged(id);
    else refresh();
  };
  return (
    <div className="min-w-0 overflow-y-auto *:data-[slot=settings-row]:border-b *:data-[slot=settings-row]:border-line">
      <SettingsRow>
        <div className="flex min-w-0 items-center gap-2">
          <ProviderMark id={id} size={17} />
          <h3 className="truncate text-base font-semibold">{displayName(id, pref)}</h3>
        </div>
        <div className="flex items-center gap-2">
          <IconButton
            title={t.refresh}
            aria-label={t.refresh}
            disabled={loading || !!busy}
            onClick={refresh}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} size={14} />
          </IconButton>
          <Button
            variant="ghost"
            onClick={() => {
              filter.current?.focus({ preventScroll: true });
              filter.current?.scrollIntoView({ block: "center" });
            }}
          >
            {t.models} <ArrowDown size={13} />
          </Button>
        </div>
      </SettingsRow>
      <SettingsRow>
        <label className="shrink-0 font-semibold" htmlFor="provider-name">
          {t.displayName}
        </label>
        <Input
          id="provider-name"
          size="sm"
          className="h-7 max-w-56"
          placeholder={names[id]}
          maxLength={36}
          value={pref.displayName ?? ""}
          onChange={(event) => change(id, { displayName: event.target.value })}
        />
      </SettingsRow>
      <SettingsRow title={t.usage} description={t.usageHint}>
        <Switch
          label={t.access(names[id])}
          checked={pref.usage}
          onCheckedChange={(usage) => change(id, { usage })}
        />
      </SettingsRow>
      <h3 className="px-4 pt-5 pb-1 text-base font-semibold">{t.setup}</h3>
      <SettingsRow title={t.cli(names[id])}>
        {info?.status === "notInstalled" ? (
          <InstallProvider provider={id} />
        ) : (
          <span className="text-sm text-muted">
            {info?.version ? "v" + info.version : loading ? t.checking : t.unavailable}
          </span>
        )}
      </SettingsRow>
      <SettingsRow wrap>
        <div className="min-w-0">
          <strong className="font-semibold">{t.account}</strong>
          {busy ? (
            <SettingsDescription role="status">
              {busy === "login" ? t.finish : t.signingOut}
            </SettingsDescription>
          ) : connected && info.account ? (
            <SettingsDescription className="wrap-anywhere">{info.account}</SettingsDescription>
          ) : null}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button
            disabled={loading || !!busy || !info?.version}
            onClick={() => (connected ? setConfirm("login") : void accountAction("login"))}
          >
            {busy === "login" && <LoaderCircle size={14} className="animate-spin" />}
            {connected ? t.change : t.signIn}
          </Button>
          {connected && (
            <Button
              variant="ghost"
              disabled={loading || !!busy}
              onClick={() => setConfirm("logout")}
            >
              {t.signOut}
            </Button>
          )}
        </div>
        {distro && !connected && info?.runtimePath && (
          <div className="w-full">
            <SettingsDescription>{t.terminal(distro)}</SettingsDescription>
            <code className="mt-2 block select-text break-all text-xs">
              {"'" +
                info.runtimePath.replaceAll("'", "'\\''") +
                "' " +
                (id === "codex" ? "login --device-auth" : "auth login")}
            </code>
          </div>
        )}
        {confirm && (
          <div className="w-full rounded-lg border border-edge bg-panel p-3">
            <strong className="font-semibold">
              {confirm === "login" ? t.confirmChange(names[id]) : t.confirmLogout(names[id])}
            </strong>
            <SettingsDescription>{t.shared}</SettingsDescription>
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirm(undefined)}>
                {t.cancel}
              </Button>
              <Button onClick={() => void accountAction(confirm)}>{t.continue}</Button>
            </div>
          </div>
        )}
        {error && (
          <span className="w-full text-xs text-danger" role="alert">
            {error}
          </span>
        )}
      </SettingsRow>
      <details className="border-b border-line px-4 py-3">
        <summary className="cursor-pointer font-semibold">{t.runtime}</summary>
        <p className="mt-2 font-mono text-xs leading-5 break-all text-muted">
          {info?.runtimePath || t.unavailable}
        </p>
      </details>
      <ProviderModels id={id} pref={pref} filterRef={filter} />
    </div>
  );
}

function updateMessage(t: Messages["settings"], state: UpdateState) {
  switch (state.status) {
    case "unavailable":
      return t.installed;
    case "checking":
      return t.checkingUpdates;
    case "current":
      return t.current;
    case "downloading":
      return t.downloading(state.version, state.percent);
    case "ready":
      return t.ready(state.version);
    default:
      return state.operation === "check" ? t.checkError : t.downloadError;
  }
}

function About() {
  const t = useMessages().settings;
  const update = useAtomValue(updateAtom);
  const result = useAtomValue(appInfoAtom);
  const [saveFailed, setSaveFailed] = useState(false);
  if (!AsyncResult.isSuccess(result))
    return (
      <p role="status" className="p-6 text-muted">
        {AsyncResult.isFailure(result) ? t.infoError : t.loading}
      </p>
    );
  return (
    <SettingsPage>
      <SettingsGroup>
        <SettingsRow
          title={t.version}
          description={
            <>
              <SettingsDescription mono>{result.value.appVersion}</SettingsDescription>
              <SettingsDescription role="status">{updateMessage(t, update)}</SettingsDescription>
            </>
          }
        >
          {update.status !== "unavailable" && update.status !== "ready" && (
            <Button
              disabled={update.status === "checking" || update.status === "downloading"}
              onClick={() => window.rofoundry.checkUpdate()}
            >
              <RefreshCw size={14} /> {update.status === "failed" ? t.retry : t.check}
            </Button>
          )}
        </SettingsRow>
        <SettingsRow
          title={t.track}
          description={
            saveFailed && (
              <p role="alert" className="mt-0.5 text-sm text-danger">
                {t.trackError}
              </p>
            )
          }
        >
          <Select<UpdateTrack>
            label={t.track}
            value={update.track}
            items={[
              { value: "stable", label: t.stable },
              { value: "canary", label: t.canary },
            ]}
            disabled={trackLocked(update)}
            onValueChange={async (track) => {
              setSaveFailed(!(await window.rofoundry.setUpdateTrack(track)));
            }}
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsPage>
  );
}
