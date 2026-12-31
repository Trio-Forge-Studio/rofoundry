import type { ReactNode } from "react";

import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { Skeleton } from "@/components/ui/skeleton";
import { useLocalePath, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

const widths = {
  form: "max-w-[25rem]",
  account: "max-w-[33.75rem]",
  text: "max-w-[42rem]",
};

/**
 * Every page outside the home page and the dashboard: what the page says on flat violet, and what
 * there is to do on white. Without `children` there is nothing left to do, and the violet takes
 * the whole page. A phone stacks the two.
 */
export function Split({
  title,
  lead,
  action,
  width = "form",
  children,
}: {
  /** An array sets one line each. Without a title, grey blocks stand in for it. */
  title?: string | readonly string[];
  lead?: ReactNode;
  action?: ReactNode;
  width?: keyof typeof widths;
  children?: ReactNode;
}) {
  const home = useMessages().site.home;
  const path = useLocalePath();
  const lines = typeof title === "string" ? [title] : (title ?? []);
  // The title shrinks until its longest word fits the column.
  const longest = Math.max(1, ...lines.flatMap((line) => line.split(/\s/)).map((w) => w.length));
  return (
    <main
      id="main"
      className={cn(
        "min-h-svh bg-card max-lg:flex max-lg:flex-col lg:grid motion-safe:lg:transition-[grid-template-columns] motion-safe:lg:duration-500 motion-safe:lg:ease-[cubic-bezier(0.2,0.8,0.2,1)]",
        children
          ? "lg:grid-cols-[minmax(0,44fr)_minmax(0,56fr)]"
          : "lg:grid-cols-[minmax(0,100fr)_minmax(0,0fr)]",
      )}
    >
      <div
        data-theme="violet"
        className={cn(
          "flex min-w-0 flex-col bg-background px-6 pt-4 pb-9 text-foreground lg:sticky lg:top-0 lg:min-h-svh lg:self-start lg:px-[clamp(1.75rem,4vw,4rem)] lg:pt-7 lg:pb-[clamp(2.5rem,7vh,4.5rem)]",
          !children && "max-lg:flex-1",
        )}
      >
        <div className="flex items-center justify-between gap-4">
          <a className="flex min-h-11 items-center" href={path("/")} aria-label={home}>
            <Logo />
          </a>
          <LanguageSwitcher className="text-sm" />
        </div>
        <div className="@container mt-auto pt-12 wrap-anywhere" aria-live="polite">
          <h1
            className={cn(
              "max-w-[8em] leading-[0.94]",
              typeof title === "string"
                ? "[--size:clamp(3rem,15vw,4.4rem)] lg:[--size:clamp(3.2rem,6.4vw,6.4rem)]"
                : "tracking-normal [--size:clamp(3.4rem,17vw,5rem)] lg:[--size:clamp(3.6rem,7.6vw,7.6rem)]",
            )}
            style={{ fontSize: `min(var(--size), calc(100cqw / ${longest * 0.56}))` }}
          >
            {lines.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
            {!title && <Skeleton className="h-[1.8em] w-[5em] max-w-full" />}
          </h1>
          {lead && (
            <div className="mt-5 max-w-[34rem] text-[1.06rem] text-muted-foreground [&_a]:font-bold [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4">
              {lead}
            </div>
          )}
          {action && (
            <div className="mt-7 grid justify-items-start gap-4 max-sm:[&_.key-big]:px-5">
              {action}
            </div>
          )}
        </div>
      </div>
      {children && (
        <div
          className={cn(
            // A flexible Turnstile challenge needs 300px, even on a 320px phone.
            "mx-auto box-content w-[calc(100%-2*clamp(10px,50vw-150px,24px))] min-w-0 py-9 wrap-anywhere lg:w-[calc(100%-5rem)] lg:self-center lg:py-16",
            widths[width],
          )}
        >
          {children}
        </div>
      )}
    </main>
  );
}
