import { Link } from "@tanstack/react-router";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  LaptopIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
} from "lucide-react";

import { Eyebrow } from "@/components/Eyebrow";
import { buttonVariants } from "@/components/ui/button";
import { localeParam, locales, useLocale, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";
import { lifetimePrice, money } from "@/price";

export function License() {
  const m = useMessages().home.license;
  const locale = useLocale();
  const benefits = [
    [RefreshCwIcon, m.updates],
    [LaptopIcon, m.devices],
    [ShieldCheckIcon, m.refund],
  ] as const;

  return (
    <section
      id="license"
      aria-labelledby="license-heading"
      className="px-(--edge) py-[clamp(4rem,8vw,9rem)]"
    >
      <div className="mx-auto grid max-w-6xl overflow-hidden rounded-xl bg-secondary max-md:max-w-xl md:grid-cols-[3fr_2fr]">
        <div className="relative isolate overflow-hidden p-[clamp(1.25rem,4.4vw,4rem)]">
          <img
            src="/license-seal.svg"
            alt=""
            className="absolute -right-[6%] -bottom-[8%] -z-1 w-[39%] -rotate-12 opacity-40 mask-l-from-40% max-lg:opacity-25"
          />
          <Eyebrow>{m.label}</Eyebrow>
          <h2
            id="license-heading"
            className="mt-4 text-[length:clamp(2rem,4.5vw,4.5rem)] max-md:text-[length:clamp(1.75rem,9vw,3.5rem)]"
          >
            {m.title}
          </h2>
          <ul className="my-6 grid gap-3 text-[length:clamp(1rem,1.3vw,1.125rem)]">
            {benefits.map(([Icon, text]) => (
              <li key={text} className="flex items-start gap-3">
                <Icon
                  className="mt-[0.18em] size-[1.2em] shrink-0 text-primary"
                  aria-hidden="true"
                />
                {text}
              </li>
            ))}
          </ul>
          <p className="max-w-[75%] text-sm text-balance text-muted-foreground">{m.separate}</p>
        </div>

        <div className="license-stub flex flex-col items-center justify-center bg-primary px-5 py-8 text-center text-primary-foreground @container lg:px-[min(4vw,4rem)]">
          <p className="font-display text-[length:min(25cqw,5.75rem)]/none font-bold tracking-tight">
            {money(locales[locale].tag, lifetimePrice, "EUR")}
          </p>
          <p className="mt-2 text-sm font-medium">{m.payment}</p>
          <Link
            className={cn(
              buttonVariants(),
              "mt-7 w-full max-w-sm bg-primary-foreground px-3 text-foreground hover:text-primary-foreground",
            )}
            to="/{-$locale}/account"
            params={{ locale: localeParam(locale) }}
          >
            {m.buy}
            <ArrowRightIcon aria-hidden="true" />
          </Link>
          <a
            className={cn(
              buttonVariants({ variant: "link", size: "inline" }),
              "mt-2 text-sm hover:text-current hover:underline",
            )}
            href="#setup"
          >
            {m.requirements}
            <ArrowDownIcon aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
