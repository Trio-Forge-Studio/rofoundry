import { Select } from "@base-ui/react/select";
import { useLocation } from "@tanstack/react-router";
import { CheckIcon, ChevronDownIcon, GlobeIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  localeList,
  locales,
  localizePath,
  rememberLocale,
  splitLocale,
  useLocale,
  useMessages,
  type Locale,
} from "@/i18n";
import { cn } from "@/lib/utils";

const labels = Object.fromEntries(localeList.map((locale) => [locale, locales[locale].label]));

/**
 * Shows the current language and lists every language. Picking one opens the current page in it
 * and remembers the choice. `compact` keeps only the globe on narrow screens; the name stays for screen readers.
 */
export function LanguageSwitcher({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const current = useLocale();
  const label = useMessages().site.language;
  const { pathname, searchStr } = useLocation();
  const open = (locale: Locale | null) => {
    if (!locale || locale === current) return;
    rememberLocale(locale);
    window.location.assign(localizePath(locale, splitLocale(pathname).path) + searchStr);
  };
  return (
    <Select.Root value={current} items={labels} onValueChange={open} modal={false}>
      <Select.Trigger
        aria-label={label}
        className={cn(
          buttonVariants({ variant: "link", size: "inline" }),
          "gap-1.5 rounded-sm data-popup-open:text-primary",
          className,
        )}
      >
        <GlobeIcon aria-hidden="true" />
        <Select.Value className={cn(compact && "max-[30rem]:sr-only")} />
        <Select.Icon className="flex">
          <ChevronDownIcon aria-hidden="true" className="size-[1em]" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          className="z-50 outline-none"
          align="end"
          sideOffset={4}
          alignItemWithTrigger={false}
        >
          <Select.Popup
            className={cn(
              "min-w-(--anchor-width) rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-[0_4px_0_var(--edge)] outline-none",
              "origin-(--transform-origin) motion-safe:transition-[opacity,scale] motion-safe:duration-150",
              "data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0",
            )}
          >
            <Select.List>
              {localeList.map((locale) => (
                <Select.Item
                  key={locale}
                  value={locale}
                  lang={locales[locale].tag}
                  className="grid min-h-11 cursor-pointer grid-cols-[1rem_1fr] items-center gap-2 rounded-sm py-2 pr-4 pl-2 outline-none select-none data-highlighted:bg-secondary data-selected:font-semibold"
                >
                  <Select.ItemIndicator className="col-start-1 flex text-primary">
                    <CheckIcon aria-hidden="true" className="size-4" />
                  </Select.ItemIndicator>
                  <Select.ItemText className="col-start-2">{locales[locale].label}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
