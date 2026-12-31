import { useState } from "react";

import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

function shortDay(tag: string, day: string) {
  return new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(day + "T00:00:00Z"),
  );
}

/**
 * Sign-ups per UTC day, one bar each. Pointing at a day or moving through the days with the
 * arrow keys shows its count, and a table under the chart lists every day for screen readers.
 */
export function SignupsChart({ days }: { days: { day: string; count: number }[] }) {
  const messages = useMessages();
  const t = messages.admin.overview;
  const [active, setActive] = useState<number>();
  const max = Math.max(1, ...days.map((entry) => entry.count));
  const current = active === undefined ? undefined : days[active];
  const move = (step: number) =>
    setActive((index) => Math.min(days.length - 1, Math.max(0, (index ?? days.length) + step)));
  return (
    <figure className="relative grid gap-3">
      <div className="flex h-5 items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground" aria-live="polite">
          {current ? t.signupsOn(current.count, shortDay(messages.tag, current.day)) : t.last30}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums" aria-hidden="true">
          {max}
        </span>
      </div>
      <div
        className="relative flex h-40 items-end border-b border-border outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
        tabIndex={0}
        aria-label={t.signups}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") move(-1);
          else if (event.key === "ArrowRight") move(1);
          else return;
          event.preventDefault();
        }}
        onFocus={() => setActive((index) => index ?? days.length - 1)}
        onBlur={() => setActive(undefined)}
        onPointerLeave={() => setActive(undefined)}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border"
          aria-hidden="true"
        />
        {days.map((entry, index) => (
          <div
            key={entry.day}
            className="flex h-full flex-1 items-end px-px sm:px-0.5"
            aria-hidden="true"
            onPointerEnter={() => setActive(index)}
          >
            <div
              className={cn(
                "w-full rounded-t-[3px] motion-safe:transition-colors",
                entry.count ? "bg-primary" : "bg-muted",
                index === active && (entry.count ? "bg-foreground" : "bg-border"),
              )}
              style={{ height: entry.count ? `${(entry.count / max) * 100}%` : "2px" }}
            />
          </div>
        ))}
      </div>
      <figcaption className="flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{days[0] ? shortDay(messages.tag, days[0].day) : ""}</span>
        <span>{days.at(-1) ? shortDay(messages.tag, days.at(-1)?.day ?? "") : ""}</span>
      </figcaption>
      {/* A table grows past the one pixel that hides it, so a box holds it. */}
      <div className="sr-only">
        <table>
          <caption>{t.signups}</caption>
          <thead>
            <tr>
              <th scope="col">{t.day}</th>
              <th scope="col">{t.count}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((entry) => (
              <tr key={entry.day}>
                <td>{shortDay(messages.tag, entry.day)}</td>
                <td>{entry.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
