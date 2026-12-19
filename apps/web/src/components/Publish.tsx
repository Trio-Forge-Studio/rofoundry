import { SceneCopy, sceneClass, scenePictureClass } from "@/components/Scene";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

export function Publish() {
  const m = useMessages().home.publish;
  return (
    <section
      id="publish"
      className={cn(
        sceneClass,
        "min-h-[max(84svh,44vw)] justify-items-end overflow-clip bg-background",
        "after:absolute after:inset-0 after:-scale-x-100 after:scrim after:content-[''] compact:after:content-none",
      )}
    >
      <img
        className={cn(
          scenePictureClass,
          "origin-[24%_72%] object-[24%_72%] compact:object-[18%_72%] scrolly:animate-settle",
        )}
        src="/beacon.webp"
        loading="lazy"
        alt=""
      />
      <SceneCopy
        label={m.label}
        title={
          <>
            {m.title} <span className="block text-primary">{m.titleAccent}</span>
          </>
        }
      >
        <p>{m.body}</p>
      </SceneCopy>
    </section>
  );
}
