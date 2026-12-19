import { Eyebrow } from "@/components/Eyebrow";
import { Hud, hudScreenClass } from "@/components/Hud";
import { InterfacePreview } from "@/components/InterfacePreview";
import { MapDemo } from "@/components/MapDemo";
import { ModelDemo } from "@/components/ModelDemo";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

// A card with its copy beside its demo.
const wide =
  "md:grid md:grid-cols-[5fr_7fr] md:items-center md:gap-[calc(var(--gap)_+_2*var(--card-spacing))]";

const prompt =
  "rounded-lg border border-[#ffffff36] bg-[#100e0ded] px-[min(3cqw,1em)] py-[0.7em] text-[length:clamp(0.75rem,2.4cqw,1.1rem)]";

function ParallelBuilds() {
  const m = useMessages().home.features;
  return (
    <div className="mb-[clamp(3rem,6vw,6rem)] grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.25fr)] items-center gap-[6vw] narrow:grid-cols-[minmax(0,1fr)] narrow:gap-6">
      <div>
        <Eyebrow className="text-current">{m.parallelLabel}</Eyebrow>
        <h2 className="my-[1.4rem] squat:my-4 squat:text-[length:clamp(2rem,4.5vw,3rem)]">
          {m.parallelTitle}
        </h2>
        <p className="max-w-[29em]">{m.parallelBody}</p>
      </div>
      <figure
        className={cn(hudScreenClass, "overflow-hidden rounded-xl bg-card text-card-foreground")}
      >
        <img
          src="/demo/pizzeria.webp"
          srcSet="/demo/pizzeria-800.webp 800w, /demo/pizzeria-1280.webp 1280w, /demo/pizzeria.webp 1672w"
          sizes="auto, 100vw"
          loading="lazy"
          width="1672"
          height="941"
          alt={m.parallelAlt}
        />
        <Hud />
        <figcaption className="absolute bottom-0 grid w-full grid-cols-2 gap-[min(2cqw,0.7rem)] px-[5%] pb-[5%]">
          {[
            ["Claude Code", m.parallelClaudeRequest],
            ["Codex", m.parallelCodexRequest],
          ].map(([agent, request]) => (
            <span key={agent} className={prompt}>
              <b className="block font-mono text-[0.83em]/[1.6] font-medium text-primary">
                {agent}
              </b>
              {request}
            </span>
          ))}
        </figcaption>
      </figure>
    </div>
  );
}

export function Features() {
  const m = useMessages().home.features;
  return (
    <section
      id="features"
      aria-label={m.label}
      className="bg-primary px-(--edge) py-[clamp(4rem,8vw,9rem)] text-primary-foreground squat:py-8"
    >
      <ParallelBuilds />

      <div className="grid gap-(--gap) [--gap:clamp(0.8rem,1.2vw,1.25rem)]">
        <Card className={wide}>
          <CardHeader>
            <Eyebrow>{m.propsLabel}</Eyebrow>
            <CardTitle>{m.propsTitle}</CardTitle>
            <CardDescription>{m.propsBody}</CardDescription>
          </CardHeader>
          <ModelDemo className="h-[clamp(31rem,40vw,35rem)] max-md:mt-[1.6rem]" />
        </Card>
        <Card className="gap-[1.6rem]">
          <CardHeader>
            <Eyebrow>{m.mapLabel}</Eyebrow>
            <CardTitle>{m.mapTitle}</CardTitle>
            <CardDescription className="max-w-[40em]">{m.mapBody}</CardDescription>
          </CardHeader>
          <MapDemo />
        </Card>
        <Card className={cn(wide, "max-md:pb-0")}>
          <CardHeader>
            <Eyebrow>{m.interfaceLabel}</Eyebrow>
            <CardTitle>{m.interfaceTitle}</CardTitle>
            <CardDescription>{m.interfaceBody}</CardDescription>
          </CardHeader>
          <InterfacePreview className="max-md:-mx-(--card-spacing) max-md:mt-[1.6rem]" />
        </Card>
      </div>
    </section>
  );
}
