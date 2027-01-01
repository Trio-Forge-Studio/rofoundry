import type { ArtEntry } from "@rofoundry/contracts";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";
import { Plus } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { Button, Pressable } from "../../ui/button.tsx";
import { isMannequin, motionKind, motionKinds, shortName, type Subject } from "./subjects.ts";

function MotionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="grid min-w-0 gap-1.5">
      <h3 className="text-xs font-semibold text-panel-muted">{label}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

const moving =
  "bg-moving/20 inset-ring inset-ring-moving/30 hover:bg-moving/38 aria-pressed:bg-moving aria-pressed:text-on-ember aria-pressed:shadow-lift";
const motionVariants = cva(
  "h-9 rounded-lg px-3.5 font-bold whitespace-nowrap transition active:translate-y-px",
  {
    variants: {
      kind: {
        rest: "bg-panel-muted/20 inset-ring inset-ring-panel-muted/30 hover:bg-panel-muted/38 aria-pressed:bg-panel-ink aria-pressed:text-panel aria-pressed:shadow-lift",
        calm: "bg-calm/20 inset-ring inset-ring-calm/30 hover:bg-calm/38 aria-pressed:bg-calm aria-pressed:text-on-ember aria-pressed:shadow-lift",
        moving: moving,
        loop: moving,
        action:
          "bg-acting/20 inset-ring inset-ring-acting/30 hover:bg-acting/38 aria-pressed:bg-acting aria-pressed:text-on-ember aria-pressed:shadow-lift",
        outdated: "border border-dashed border-edge text-panel-muted hover:bg-panel-muted/38",
      },
    },
  },
);

function MotionButton({
  kind,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof motionVariants>) {
  return <Pressable type="button" data-motion className={motionVariants({ kind })} {...props} />;
}

/** Every clip of a model is one button. The color says what kind of motion it is. */
export function Motions({
  subject,
  clip,
  onPlay,
  ask,
}: {
  subject: Subject;
  clip: ArtEntry | undefined;
  onPlay: (clip: ArtEntry | undefined) => void;
  ask: (text: string, file?: string) => void;
}) {
  const t = useMessages();
  const a = t.art;
  const { name, model, clips, outdated } = subject;
  const length = (value: number) =>
    t.assets.vfx.seconds(value.toLocaleString(t.tag, { maximumFractionDigits: 1 }));
  return (
    <div className="-m-0.75 flex max-h-[132px] flex-wrap items-end gap-x-4.5 gap-y-2.5 overflow-y-auto p-0.75">
      <MotionGroup label={a.pose}>
        <MotionButton kind="rest" aria-pressed={!clip} onClick={() => onPlay(undefined)}>
          {a.rest}
        </MotionButton>
      </MotionGroup>
      {motionKinds.map((kind) => {
        const group = clips.filter((entry) => motionKind(entry) === kind);
        return (
          group.length > 0 && (
            <MotionGroup key={kind} label={a.motions[kind]}>
              {group.map((entry) => (
                <MotionButton
                  key={entry.file}
                  kind={kind}
                  aria-pressed={entry === clip}
                  title={`${entry.name} · ${length(entry.duration)}`}
                  onClick={() => onPlay(entry)}
                >
                  {shortName(entry.name, name)}
                </MotionButton>
              ))}
            </MotionGroup>
          )
        );
      })}
      {outdated.length > 0 && (
        <MotionGroup label={a.outdated}>
          {outdated.map((entry) => (
            <MotionButton
              key={entry.file}
              kind="outdated"
              title={a.redo}
              onClick={() => ask(a.redoAnimation(entry.name, entry.file), entry.file)}
            >
              {shortName(entry.name, name)}
            </MotionButton>
          ))}
        </MotionGroup>
      )}
      <Button
        type="button"
        className="ml-auto"
        onClick={() =>
          ask(
            model
              ? a.animateModel(name, model.file)
              : a.animateRig(isMannequin(subject.rig) ? subject.rig : name),
            model?.file,
          )
        }
      >
        <Plus size={15} /> {a.newAnimation}
      </Button>
    </div>
  );
}
