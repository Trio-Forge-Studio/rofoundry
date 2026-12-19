import { ArrowDownIcon } from "lucide-react";

import { Eyebrow } from "@/components/Eyebrow";
import { buttonVariants } from "@/components/ui/button";
import { useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

export function License() {
  const m = useMessages().home.license;
  return (
    <section id="license" className="px-(--edge) py-[clamp(4rem,8vw,9rem)] text-center">
      <Eyebrow className="justify-center">{m.label}</Eyebrow>
      <h2 className="mx-auto mt-[1.4rem] mb-[1.8rem] text-[length:clamp(3rem,6vw,7rem)]">
        {m.title}
      </h2>
      <p>{m.body}</p>
      <p className="text-muted-foreground">{m.launch}</p>
      <a
        className={cn(
          buttonVariants({ variant: "link", size: "inline" }),
          "mt-5 text-primary hover:text-foreground",
        )}
        href="#setup"
      >
        {m.requirements}
        <ArrowDownIcon />
      </a>
    </section>
  );
}
