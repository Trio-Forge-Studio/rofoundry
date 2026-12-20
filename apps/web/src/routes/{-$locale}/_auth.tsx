import { Link, Outlet, createFileRoute, useMatchRoute } from "@tanstack/react-router";

import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { localeOfParam, messagesFor, useLocaleParams, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/{-$locale}/_auth")({
  head: ({ params }) => ({
    meta: [
      { title: messagesFor(localeOfParam(params.locale)).auth.title },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: AccountLayout,
});

function AccountLayout() {
  const localeParams = useLocaleParams();
  const messages = useMessages();
  const matchRoute = useMatchRoute();
  // The account and admin pages draw their own bar and columns.
  if (
    matchRoute({ to: "/{-$locale}/account" }) ||
    matchRoute({ to: "/{-$locale}/admin", fuzzy: true })
  )
    return <Outlet />;
  const logo = (
    <Link
      className="flex min-h-11 w-fit items-center"
      to="/{-$locale}"
      params={localeParams}
      aria-label={messages.site.home}
    >
      <img
        className="w-36 md:w-42"
        src="/horizontal-dark.svg"
        width="536"
        height="100"
        alt="Rofoundry"
      />
    </Link>
  );
  // On phones the row sits on the banner photo, so the switcher keeps the brighter text colour.
  const top = (
    <div className="flex items-center justify-between gap-4">
      {logo}
      <LanguageSwitcher className="min-h-11 font-medium md:text-muted-foreground" />
    </div>
  );
  const content = (
    <div
      className={cn(
        "mx-auto grid w-full max-w-[26rem] gap-6 wrap-anywhere",
        "[&_h1]:text-[length:clamp(2rem,5vw,3rem)] [&_h1]:tracking-tight",
        "[&_p]:text-base [&_p:not([role])]:text-muted-foreground",
      )}
    >
      <Outlet />
    </div>
  );
  if (matchRoute({ to: "/{-$locale}/device" })) {
    return (
      <main className="mx-auto mt-[clamp(2rem,10svh,7rem)] mb-16 grid max-w-[27.5rem] gap-10 px-5">
        {top}
        {content}
      </main>
    );
  }

  const signUp = matchRoute({ to: "/{-$locale}/sign-up" });
  return (
    <main className="relative grid min-h-svh [--banner:clamp(8rem,22svh,15rem)] md:grid-cols-2">
      <div
        className={cn(
          "relative z-1 flex min-w-0 flex-col py-6 after:flex-1",
          // Leave 300px for a flexible Turnstile challenge even on a 320px phone.
          "px-[clamp(0.625rem,50vw_-_150px,1.5rem)]",
          "md:px-[clamp(2rem,3.5vw,4rem)] md:py-[clamp(1.5rem,5svh,4rem)]",
        )}
      >
        <div className="min-h-(--banner) flex-1 md:min-h-20">{top}</div>
        {content}
      </div>
      <picture
        className={cn(
          "absolute inset-x-0 top-0 h-(--banner) overflow-hidden",
          "max-md:mask-b-from-65% max-md:after:absolute max-md:after:inset-0",
          "max-md:after:bg-linear-130 max-md:after:from-background/70 max-md:after:to-transparent max-md:after:to-55%",
          "md:sticky md:top-5 md:my-5 md:mr-5 md:h-[calc(100svh-2.5rem)] md:rounded-[1.25rem]",
        )}
      >
        <source media="(width < 48rem)" srcSet="/foundry.webp" />
        <img
          className={cn(
            "size-full object-cover object-[72%_78%]",
            signUp ? "md:object-[71%_54%]" : "md:object-[12%_60%]",
          )}
          src={signUp ? "/crossing.webp" : "/beacon.webp"}
          alt=""
        />
      </picture>
    </main>
  );
}
