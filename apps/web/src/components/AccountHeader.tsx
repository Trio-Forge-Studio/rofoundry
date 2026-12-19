import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { buttonVariants } from "@/components/ui/button";
import { useLocalePath, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

/** The bar of the account and legal pages. `children` holds the actions that need a session. */
export function AccountHeader({ label, children }: { label?: string; children?: React.ReactNode }) {
  const m = useMessages().site;
  const path = useLocalePath();
  return (
    <header className="border-b border-white/8">
      <nav
        aria-label={label ?? m.accountNav}
        className="mx-auto flex max-w-[50rem] items-center justify-between gap-4 px-5 py-3"
      >
        <a className="flex min-h-11 w-fit items-center" href={path("/")} aria-label={m.home}>
          <img
            className="w-32 md:w-36"
            src="/horizontal-dark.svg"
            width="536"
            height="100"
            alt="Rofoundry"
          />
        </a>
        <div className="flex items-center gap-[clamp(0.75rem,3vw,1.5rem)] text-sm">
          <a
            className={cn(
              buttonVariants({ variant: "link", size: "inline" }),
              "font-medium text-muted-foreground",
              // With account actions beside it, phones keep the logo as the way home.
              children && "max-[25rem]:hidden",
            )}
            href={path("/")}
          >
            {m.backToSite}
          </a>
          <LanguageSwitcher className="min-h-11 font-medium text-muted-foreground" compact />
          {children}
        </div>
      </nav>
    </header>
  );
}
