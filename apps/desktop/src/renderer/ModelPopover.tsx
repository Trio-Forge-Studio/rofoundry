import { useMessages } from "./i18n/runtime.ts";
import { Popover } from "@base-ui/react/popover";
import type { Provider } from "@rofoundry/contracts";
import { Check, Plus, Search, Star, X } from "./icons.tsx";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { CustomModelForm } from "./CustomModelForm.tsx";
import { type modelCatalog, toggleFavorite } from "./modelPreferences.ts";
import { ProviderMark } from "./ProviderControls.tsx";
import { InstallProvider } from "./InstallProvider.tsx";
import { useCommands } from "./keybindings/dispatcher.ts";
import { isMac } from "./keybindings/store.ts";
import { change, useProviderNames } from "./providers.ts";
import { Button, buttonVariants, IconButton, iconButtonVariants, Pressable } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { Input } from "./ui/input.tsx";
import { popupVariants } from "./ui/menu.tsx";

export type ModelCatalogs = Record<Provider, ReturnType<typeof modelCatalog>>;

type Controls =
  | {
      kind: "composer";
      anchor: RefObject<HTMLDivElement | null>;
      /** The options of the chosen model, in a column beside the list. */
      options: ReactNode;
    }
  | { kind: "settings"; resetLabel: string; reset: () => void };

const choices = '[data-slot="model-choice"]:not(:disabled)';
const optionControls = 'button, [role="switch"]';
/** What a row shows only under the pointer or the focus. A touch screen always shows it. */
const revealed =
  "group-hover/model:opacity-100 group-has-focus-visible/model:opacity-100 motion-safe:transition-opacity motion-safe:duration-100 pointer-fine:opacity-0";

export function ModelPopover({
  children,
  providers,
  catalogs,
  provider,
  model,
  controls,
  onChoose,
  disabled = false,
}: {
  children: ReactNode;
  providers: readonly Provider[];
  catalogs: ModelCatalogs;
  provider: Provider;
  model: string;
  controls: Controls;
  onChoose: (id: Provider, key: string) => void;
  disabled?: boolean;
}) {
  const t = useMessages().models;
  const names = useProviderNames();
  const [open, setOpen] = useState(false);
  const settings = controls.kind === "settings";
  const initial = providers.includes(provider) ? provider : (providers[0] ?? provider);
  const unlisted = !!model && !catalogs[provider].models.some((item) => item.id === model);
  const [tab, setTab] = useState<Provider | "favorites">(initial);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLDivElement>(null);
  const focusOptions = () =>
    (
      aside.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      aside.current?.querySelector<HTMLElement>(optionControls)
    )?.focus();
  const [adding, setAdding] = useState(false);
  const destination = tab === "favorites" ? initial : tab;
  const selectedTab = !query && tab !== "favorites" && providers.includes(tab) ? tab : undefined;
  const status = selectedTab && catalogs[selectedTab].status;
  function toggle(next: boolean) {
    setOpen(next);
    if (next) show(initial);
  }
  useCommands(
    controls.kind === "composer"
      ? {
          "composer.pickModel": () => {
            // The composer of a view that is not on screen leaves the shortcut to another one.
            if (disabled || !controls.anchor.current?.checkVisibility()) return false;
            toggle(!open);
            return true;
          },
        }
      : {},
    controls.kind === "composer" && open ? { modelPickerOpen: true } : {},
  );
  function show(next: typeof tab) {
    setTab(next);
    setSearch("");
    if (list.current) list.current.scrollTop = 0;
  }
  function emptyList() {
    if (!providers.length) return t.noProviders;
    if (query || tab === "favorites")
      return (
        <>
          {query ? t.noMatches : t.starHint}
          <Button type="button" onClick={() => show(initial)}>
            {query ? t.clearSearch : t.browse}
          </Button>
        </>
      );
    if (status === "signedOut") return t.signIn(names[tab]);
    return (
      <>
        {t.noVisible(names[tab])}
        <Button type="button" onClick={() => setAdding(true)}>
          {t.addCustom}
        </Button>
      </>
    );
  }
  function choose(id: Provider, key: string) {
    onChoose(id, key);
    if (controls.kind === "settings") return setOpen(false);
    // A choice ends the search, so that Escape then closes the picker.
    if (query) show(id);
    // The picker stays open for the options of the new model, which show on the next frame.
    requestAnimationFrame(() => {
      list.current
        ?.querySelector(choices + '[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
      focusOptions();
    });
  }
  const rows = providers
    .flatMap((id) => {
      const { preference, models, missing } = catalogs[id];
      const options =
        id === provider && unlisted
          ? [{ id: model, name: missing(model) ? t.unavailable(model) : model }, ...models]
          : models;
      return options.map((item) => ({
        id: item.id,
        name: item.name,
        provider: id,
        favorite: !!preference.favorites?.includes(item.id),
      }));
    })
    .filter((item) =>
      query
        ? [names[item.provider], item.name, item.id].join(" ").toLowerCase().includes(query)
        : tab === "favorites"
          ? item.favorite
          : item.provider === tab,
    );

  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      {children}
      {!disabled && (
        <Popover.Portal>
          <Popover.Positioner
            className="z-50"
            {...(controls.kind === "composer"
              ? { anchor: controls.anchor, side: "top", align: "end", sideOffset: 11 }
              : { side: "bottom", align: "end", sideOffset: 5 })}
            collisionPadding={{ top: 50, right: 10, bottom: 10, left: 10 }}
          >
            <Popover.Popup
              initialFocus={input}
              className={cn(
                popupVariants({ padding: "none" }),
                "flex max-h-(--available-height) flex-col overflow-hidden",
                settings
                  ? "w-[min(320px,var(--available-width))]"
                  : "w-[min(460px,var(--available-width))]",
              )}
              data-context={controls.kind}
              aria-label={t.picker}
              onKeyDown={(event) => {
                if (event.key === "Escape" && search && !adding) {
                  event.stopPropagation();
                  show(tab);
                  input.current?.focus();
                }
                // By place on the keyboard, because a French layout types its digits with Shift.
                const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
                const pick = digit && rows[Number(digit) - 1];
                if (!pick || adding || event.altKey || event.shiftKey) return;
                if (!(isMac ? event.metaKey : event.ctrlKey)) return;
                event.preventDefault();
                if (pick.provider !== provider || pick.id !== model || !unlisted)
                  choose(pick.provider, pick.id);
              }}
            >
              <div className={cn("flex min-h-0", !settings && "h-80")}>
                <div className="flex flex-none flex-col gap-1 bg-current/4 p-1.5">
                  <IconButton
                    type="button"
                    tone="soft"
                    title={t.favorites}
                    aria-label={t.favorites}
                    aria-pressed={!query && tab === "favorites"}
                    onClick={() => show("favorites")}
                  >
                    <Star size={17} filled />
                  </IconButton>
                  {providers.map((id) => (
                    <IconButton
                      type="button"
                      tone="soft"
                      key={id}
                      title={names[id]}
                      aria-label={names[id]}
                      aria-pressed={!query && tab === id}
                      onClick={() => show(id)}
                    >
                      <ProviderMark id={id} size={17} />
                    </IconButton>
                  ))}
                  {providers.length > 0 && (
                    <Popover.Root open={adding} onOpenChange={setAdding}>
                      <Popover.Trigger
                        className={cn(iconButtonVariants({ tone: "soft" }), "mt-auto")}
                        title={t.customTitle}
                        aria-label={t.customTitle}
                      >
                        <Plus size={17} />
                      </Popover.Trigger>
                      <Popover.Portal>
                        <Popover.Positioner
                          className="z-50"
                          side="right"
                          align="end"
                          sideOffset={8}
                        >
                          <Popover.Popup
                            className={cn(
                              popupVariants({ padding: "panel" }),
                              "max-h-(--available-height) w-[min(308px,var(--available-width))] overflow-auto [&_input]:basis-full",
                            )}
                            aria-label={t.customTitle}
                          >
                            <strong className="font-semibold wrap-anywhere">
                              {t.addTo(names[destination])}
                            </strong>
                            <CustomModelForm
                              id={destination}
                              pref={catalogs[destination].preference}
                              onCancel={() => setAdding(false)}
                              onAdd={(key) => {
                                setAdding(false);
                                show(destination);
                                choose(destination, key);
                              }}
                            />
                          </Popover.Popup>
                        </Popover.Positioner>
                      </Popover.Portal>
                    </Popover.Root>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="mx-3 flex h-10 flex-none items-center gap-2">
                    <Search size={15} className="opacity-68" />
                    <Input
                      variant="bare"
                      ref={input}
                      aria-label={t.search}
                      placeholder={t.searchPlaceholder}
                      autoComplete="off"
                      spellCheck={false}
                      value={search}
                      onChange={(event) => {
                        setSearch(event.target.value);
                        if (list.current) list.current.scrollTop = 0;
                      }}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing) return;
                        const first = list.current?.querySelector<HTMLButtonElement>(choices);
                        if (event.key === "ArrowDown") {
                          event.preventDefault();
                          first?.focus();
                        }
                        if (event.key === "Enter") {
                          event.preventDefault();
                          first?.click();
                        }
                      }}
                    />
                    {search && (
                      <IconButton
                        type="button"
                        tone="soft"
                        size="xs"
                        aria-label={t.clearSearch}
                        onClick={() => {
                          show(tab);
                          input.current?.focus();
                        }}
                      >
                        <X size={14} />
                      </IconButton>
                    )}
                  </div>
                  <div
                    className={cn(
                      "overflow-auto px-1.5 pb-1.5",
                      settings ? "max-h-[238px] min-h-[60px]" : "min-h-0 flex-1",
                    )}
                    ref={list}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowRight" && aside.current) {
                        event.preventDefault();
                        focusOptions();
                      }
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                      event.preventDefault();
                      const shown = Array.from(
                        event.currentTarget.querySelectorAll<HTMLButtonElement>(choices),
                      );
                      const index = shown.findIndex((button) =>
                        button.parentElement?.contains(document.activeElement),
                      );
                      if (event.key === "ArrowUp") (shown[index - 1] ?? input.current)?.focus();
                      else shown[index + 1]?.focus();
                    }}
                  >
                    {selectedTab && status === "notInstalled" && (
                      <div className={rows.length ? "py-2" : "grid h-full place-content-center"}>
                        <InstallProvider provider={selectedTab} />
                      </div>
                    )}
                    {rows.map((item, index) => {
                      const active = item.provider === provider && item.id === model;
                      const disabledChoice = active && unlisted;
                      return (
                        <div
                          key={item.provider + ":" + item.id}
                          className="group/model mb-0.5 grid h-7.5 grid-cols-[minmax(0,1fr)_27px_auto] items-center gap-0.5 rounded-sm pr-1 pl-2 last:mb-0 hover:bg-current/9 has-focus-visible:bg-current/9"
                        >
                          <Pressable
                            type="button"
                            data-slot="model-choice"
                            className="flex h-full min-w-0 items-center gap-2 rounded-md text-left whitespace-nowrap *:first:opacity-64"
                            disabled={disabledChoice}
                            title={names[item.provider] + " · " + item.name}
                            aria-description={names[item.provider]}
                            aria-pressed={active}
                            onClick={() => choose(item.provider, item.id)}
                          >
                            <ProviderMark id={item.provider} size={15} />
                            <span className="truncate">{item.name}</span>
                            {active && <Check size={13} className="text-current/68" />}
                          </Pressable>
                          {!disabledChoice && (
                            <span className={cn("ml-0.75", !item.favorite && revealed)}>
                              <IconButton
                                type="button"
                                tone="accent"
                                size="sm"
                                aria-label={t.favorite(item.name)}
                                aria-pressed={item.favorite}
                                onClick={() =>
                                  change(
                                    item.provider,
                                    toggleFavorite(catalogs[item.provider].preference, item.id),
                                  )
                                }
                              >
                                <Star size={14} filled={item.favorite} />
                              </IconButton>
                            </span>
                          )}
                          {!disabledChoice && index < 9 && (
                            <kbd
                              aria-hidden="true"
                              className="ml-0 min-w-11 border-0 bg-current/9 text-center text-current/68 tabular-nums opacity-100"
                            >
                              {(isMac ? "⌘" : "Ctrl+") + (index + 1)}
                            </kbd>
                          )}
                        </div>
                      );
                    })}
                    {!rows.length && status !== "notInstalled" && (
                      <div className="grid h-full place-content-center justify-items-center gap-2 text-center text-panel-muted">
                        {emptyList()}
                      </div>
                    )}
                  </div>
                </div>
                {controls.kind === "composer" && (
                  <div
                    ref={aside}
                    className="flex w-40 flex-none flex-col"
                    onKeyDown={(event) => {
                      if (event.key === "ArrowLeft") {
                        event.preventDefault();
                        (
                          list.current?.querySelector<HTMLElement>(
                            choices + '[aria-pressed="true"]',
                          ) ?? input.current
                        )?.focus();
                      }
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                      event.preventDefault();
                      const shown = Array.from(
                        event.currentTarget.querySelectorAll<HTMLElement>(optionControls),
                      );
                      const index = shown.findIndex((button) => button === document.activeElement);
                      shown[index + (event.key === "ArrowUp" ? -1 : 1)]?.focus();
                    }}
                  >
                    {controls.options}
                  </div>
                )}
              </div>
              {controls.kind === "settings" && (
                <div className="flex-none p-2">
                  <Popover.Close
                    className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "w-full")}
                    onClick={controls.reset}
                  >
                    {controls.resetLabel}
                    {!model && <Check size={13} />}
                  </Popover.Close>
                </div>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}
