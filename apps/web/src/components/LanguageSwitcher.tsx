import { useLocation } from "@tanstack/react-router";
import { GlobeIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { locales, localizePath, rememberLocale, splitLocale, useLocale, type Locale } from "@/i18n";
import { cn } from "@/lib/utils";

/** A link to the current page in the other language. Following it remembers the choice. */
/** `compact` keeps only the globe on narrow screens; the name stays for screen readers. */
export function LanguageSwitcher({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const current = useLocale();
  const other: Locale = current === "en" ? "fr" : "en";
  const { pathname, searchStr } = useLocation();
  const href = localizePath(other, splitLocale(pathname).path) + searchStr;
  const { tag, label } = locales[other];
  return (
    <a
      className={cn(buttonVariants({ variant: "link", size: "inline" }), "gap-1.5", className)}
      href={href}
      hrefLang={tag}
      lang={tag}
      onClick={() => rememberLocale(other)}
    >
      <GlobeIcon aria-hidden="true" />
      <span className={cn(compact && "max-[30rem]:sr-only")}>{label}</span>
    </a>
  );
}
