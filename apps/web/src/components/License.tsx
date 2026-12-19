import { Link } from "@tanstack/react-router";
import { ArrowDownIcon } from "lucide-react";

import { Eyebrow } from "@/components/Eyebrow";
import { buttonVariants } from "@/components/ui/button";
import { localeParam, useLocale, useMessages } from "@/i18n";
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
      <p className="text-muted-foreground">{m.price}</p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
        <Link
          className={buttonVariants({ variant: "inverse" })}
          to="/{-$locale}/account"
          params={{ locale: localeParam(useLocale()) }}
        >
          {m.buy}
        </Link>
        <a
          className={cn(
            buttonVariants({ variant: "link", size: "inline" }),
            "text-primary hover:text-foreground",
          )}
          href="#setup"
        >
          {m.requirements}
          <ArrowDownIcon />
        </a>
      </div>
    </section>
  );
}
