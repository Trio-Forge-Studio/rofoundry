import { ArrowUpIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-(--edge) py-8 text-[0.9rem] text-muted-foreground narrow:grid [&_p]:text-[0.9rem]">
      <p>Rofoundry by Trio Forge Studio</p>
      <p>Rofoundry is not affiliated with Roblox.</p>
      <div className="flex gap-x-6">
        {[
          ["/privacy-policy", "Privacy"],
          ["/terms-of-service", "Terms"],
        ].map(([href, label]) => (
          <a key={href} className={buttonVariants({ variant: "link", size: "inline" })} href={href}>
            {label}
          </a>
        ))}
      </div>
      <a
        className={cn(
          buttonVariants({ variant: "link", size: "inline" }),
          "ml-auto text-foreground narrow:ml-0",
        )}
        href="#top"
      >
        Back to top
        <ArrowUpIcon />
      </a>
    </footer>
  );
}
