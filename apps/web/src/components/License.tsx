import { ArrowDownIcon } from "lucide-react";

import { Eyebrow } from "@/components/Eyebrow";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function License() {
  return (
    <section id="license" className="px-(--edge) py-[clamp(4rem,8vw,9rem)] text-center">
      <Eyebrow className="justify-center">Rofoundry for Windows</Eyebrow>
      <h2 className="mx-auto mt-[1.4rem] mb-[1.8rem] text-[length:clamp(3rem,6vw,7rem)]">
        One lifetime license.
      </h2>
      <p>Pay once for the Windows app. Your Claude Code or Codex plan is separate.</p>
      <p className="text-muted-foreground">€119.99 or US$129.99, taxes included.</p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
        <a className={buttonVariants({ variant: "inverse" })} href="/account">
          Buy Rofoundry
        </a>
        <a
          className={cn(
            buttonVariants({ variant: "link", size: "inline" }),
            "text-primary hover:text-foreground",
          )}
          href="#setup"
        >
          Check what you’ll need
          <ArrowDownIcon />
        </a>
      </div>
    </section>
  );
}
