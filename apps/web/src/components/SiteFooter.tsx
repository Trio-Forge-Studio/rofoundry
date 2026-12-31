import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Logo } from "@/components/Logo";
import { useLocalePath, useMessages } from "@/i18n";

export function SiteFooter() {
  const m = useMessages().site;
  const path = useLocalePath();
  return (
    <footer className="flex flex-wrap items-center gap-x-7 gap-y-2 bg-rail px-(--gutter) py-4 text-[0.95rem] text-rail-foreground [&_a:hover]:text-white [&_a]:underline-offset-4 [&_a:hover]:underline">
      <Logo name={false} />
      <p>{m.byline}</p>
      <p>{m.notAffiliated}</p>
      <div className="ml-auto flex items-center gap-x-5 max-md:ml-0">
        <a className="inline-flex min-h-11 items-center" href={path("/privacy-policy")}>
          {m.privacy}
        </a>
        <a className="inline-flex min-h-11 items-center" href={path("/terms-of-service")}>
          {m.terms}
        </a>
        <LanguageSwitcher />
      </div>
    </footer>
  );
}
