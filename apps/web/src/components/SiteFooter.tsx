import { ArrowUpIcon } from "lucide-react";

import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { buttonVariants } from "@/components/ui/button";
import { useLocalePath, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

export function SiteFooter() {
  const m = useMessages().site;
  const path = useLocalePath();
  return (
    <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-(--edge) py-8 text-[0.9rem] text-muted-foreground narrow:grid [&_p]:text-[0.9rem]">
      <p>{m.byline}</p>
      <p>{m.notAffiliated}</p>
      <div className="flex gap-x-6">
        {[
          ["/privacy-policy", m.privacy],
          ["/terms-of-service", m.terms],
        ].map(([href = "", label]) => (
          <a
            key={href}
            className={buttonVariants({ variant: "link", size: "inline" })}
            href={path(href)}
          >
            {label}
          </a>
        ))}
        <LanguageSwitcher />
      </div>
      <a
        className={cn(
          buttonVariants({ variant: "link", size: "inline" }),
          "ml-auto text-foreground narrow:ml-0",
        )}
        href="#top"
      >
        {m.backToTop}
        <ArrowUpIcon />
      </a>
    </footer>
  );
}
