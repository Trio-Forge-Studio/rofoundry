import { AccountHeader } from "@/components/AccountHeader";
import { Eyebrow } from "@/components/Eyebrow";
import { SiteFooter } from "@/components/SiteFooter";
import { useMessages } from "@/i18n";
import { HOME } from "@/seo";

/** The `head` of a legal page: its own title, description and canonical address. */
export function legalHead(title: string, description: string, path: string) {
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:site_name", content: "Rofoundry" },
      { property: "og:type", content: "website" },
      { property: "og:url", content: `${HOME}${path}` },
    ],
  };
}

/** A link that shows its own address, without the scheme. */
export function A({ href, children }: { href: string; children?: React.ReactNode }) {
  return <a href={href}>{children ?? href.replace(/^(https:\/\/|mailto:)/, "")}</a>;
}

export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  /** The ISO date the text last changed. It is also the date it takes effect. */
  updated: string;
  children: React.ReactNode;
}) {
  const date = new Date(`${updated}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <>
      <AccountHeader label={useMessages().site.siteNav} />
      <main
        id="main"
        className={[
          "mx-auto max-w-[46rem] px-5 pt-[clamp(2rem,7svh,4rem)] pb-20 wrap-anywhere",
          "[&_h2]:mt-14 [&_h2]:mb-4 [&_h2]:scroll-mt-6 [&_h2]:text-[length:clamp(1.5rem,3vw,1.9rem)] [&_h2]:tracking-tight",
          "[&_h3]:mt-8 [&_h3]:mb-2 [&_h3]:text-[1.05rem] [&_h3]:font-semibold",
          "[&_p]:my-3 [&_p]:text-base [&_p]:text-muted-foreground [&_li]:text-muted-foreground",
          "[&_ul]:my-3 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-2 [&_ul]:pl-5 [&_li]:marker:text-primary",
          "[&_strong]:font-semibold [&_strong]:text-foreground",
          "[&_a]:text-foreground [&_a]:underline [&_a]:decoration-primary [&_a]:underline-offset-3 [&_a:hover]:text-primary",
          "[&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-foreground",
        ].join(" ")}
      >
        <header className="mb-8 grid gap-3">
          <Eyebrow>Legal</Eyebrow>
          <h1 className="text-[length:clamp(2.2rem,6vw,3.2rem)] tracking-tight">{title}</h1>
          <p className="my-0!">
            Effective and last updated <time dateTime={updated}>{date}</time>
          </p>
        </header>
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
