import type { ArtEntry } from "@rofoundry/contracts";
import type { ReactNode } from "react";
import { Plus } from "../../icons.tsx";
import { useMessages } from "../../i18n/runtime.ts";
import { isMannequin, motionKind, motionKinds, shortName, type Subject } from "./subjects.ts";

function MotionGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <h3>{label}</h3>
      <div>{children}</div>
    </div>
  );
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
    <div className="art-motions">
      <MotionGroup label={a.pose}>
        <button
          type="button"
          className="art-motion"
          data-kind="rest"
          aria-pressed={!clip}
          onClick={() => onPlay(undefined)}
        >
          {a.rest}
        </button>
      </MotionGroup>
      {motionKinds.map((kind) => {
        const group = clips.filter((entry) => motionKind(entry) === kind);
        return (
          group.length > 0 && (
            <MotionGroup key={kind} label={a.motions[kind]}>
              {group.map((entry) => (
                <button
                  key={entry.file}
                  type="button"
                  className="art-motion"
                  data-kind={kind}
                  aria-pressed={entry === clip}
                  title={`${entry.name} · ${length(entry.duration)}`}
                  onClick={() => onPlay(entry)}
                >
                  {shortName(entry.name, name)}
                </button>
              ))}
            </MotionGroup>
          )
        );
      })}
      {outdated.length > 0 && (
        <MotionGroup label={a.outdated}>
          {outdated.map((entry) => (
            <button
              key={entry.file}
              type="button"
              className="art-motion"
              data-kind="outdated"
              title={a.redo}
              onClick={() => ask(a.redoAnimation(entry.name, entry.file), entry.file)}
            >
              {shortName(entry.name, name)}
            </button>
          ))}
        </MotionGroup>
      )}
      <button
        type="button"
        className="secondary art-add"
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
      </button>
    </div>
  );
}
