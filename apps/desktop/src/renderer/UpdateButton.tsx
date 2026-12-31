import { Popover } from "@base-ui/react/popover";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";

import { createProjectAtom, updateAtom } from "./atoms.ts";
import { useMessages } from "./i18n/runtime.ts";
import { CircleArrowUp, RefreshCw } from "./icons.tsx";
import { Button, buttonVariants } from "./ui/button.tsx";
import { cn } from "./ui/cn.ts";
import { popupVariants } from "./ui/menu.tsx";
import { railButtonVariants } from "./ui/rail.tsx";

/** Shown once an update is downloaded. It opens what changed, with the restart below it. */
export function UpdateButton({ rail = false }: { rail?: boolean }) {
  const { tag, workspace: t } = useMessages();
  const update = useAtomValue(updateAtom);
  const creating = useAtomValue(createProjectAtom).waiting;
  const [open, setOpen] = useState<"hover" | "click" | false>(false);
  if (update.status !== "ready") return null;
  const day = (date: string) =>
    new Date(date).toLocaleDateString(tag, { day: "numeric", month: "long" });
  const language = tag.slice(0, 2);
  const date = update.notes.find(({ version }) => version === update.version)?.date;

  return (
    <Popover.Root
      open={open !== false}
      onOpenChange={(next, { reason }) => {
        // A click keeps open what the hover opened, until a second click or a click elsewhere.
        if (reason === "trigger-hover") setOpen((now) => (now === "click" ? now : next && "hover"));
        else if (reason === "trigger-press") setOpen((now) => (now === "click" ? false : "click"));
        else setOpen(next && "click");
      }}
    >
      <Popover.Trigger
        openOnHover
        delay={150}
        closeDelay={150}
        className={
          rail
            ? railButtonVariants()
            : cn(
                buttonVariants({ variant: "ghost-accent" }),
                "group-has-data-[slot=project-rail]/shell:hidden",
              )
        }
      >
        <CircleArrowUp size={16} filled className={rail ? "text-ember" : undefined} />
        <span className={rail ? "compact:sr-only" : undefined}>{t.update}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side={rail ? "right" : "bottom"}
          align="end"
          sideOffset={8}
          collisionPadding={12}
          collisionAvoidance={{ fallbackAxisSide: "none" }}
          className="z-50"
        >
          <Popover.Popup
            className={cn(
              popupVariants({ padding: "none" }),
              "flex max-h-[min(32rem,var(--available-height))] w-88 max-w-(--available-width) flex-col",
            )}
          >
            <div className="px-4 pt-3.5 pb-3">
              <Popover.Title className="text-sm font-semibold">{t.updateReady}</Popover.Title>
              <p className="text-xs text-panel-muted">
                {update.version}
                {date && ` · ${day(date)}`}
              </p>
            </div>
            {update.notes.length > 0 && (
              <div className="min-h-0 space-y-4 overflow-y-auto px-4 pb-3" tabIndex={0}>
                {update.notes.map((note) => (
                  <section key={note.version}>
                    {note.version !== update.version && (
                      <h3 className="mb-1.5 text-xs font-medium text-panel-muted">
                        {note.version} · {day(note.date)}
                      </h3>
                    )}
                    <ul className="list-disc space-y-1.5 pl-4 marker:text-panel-muted">
                      {(note.highlights[language] ?? note.highlights["en"] ?? []).map(
                        ({ label, text }) => (
                          <li key={text} className="wrap-anywhere">
                            {label && <strong>{label}. </strong>}
                            {text}
                          </li>
                        ),
                      )}
                    </ul>
                    {note.more > 0 && (
                      <p className="mt-1.5 text-xs text-panel-muted">{t.moreChanges(note.more)}</p>
                    )}
                  </section>
                ))}
              </div>
            )}
            <div className="border-t border-current/10 p-3">
              <Button
                variant="primary"
                className="w-full"
                disabled={creating}
                onClick={() => window.rofoundry.restartUpdate()}
              >
                <RefreshCw size={14} /> {t.restart}
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
