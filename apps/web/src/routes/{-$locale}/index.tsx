import { createFileRoute } from "@tanstack/react-router";

import { Faq } from "@/components/Faq";
import { Features } from "@/components/Features";
import { License } from "@/components/License";
import { Publish } from "@/components/Publish";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { Story } from "@/components/Story";
import { monoFont } from "@/fonts";
import { localeOfParam, locales, messagesFor } from "@/i18n";
import { homeUrl, IMAGE, jsonLd } from "@/seo";

export const Route = createFileRoute("/{-$locale}/")({
  head: ({ params }) => {
    const locale = localeOfParam(params.locale);
    const messages = messagesFor(locale);
    const { title, description, socialDescription, imageAlt } = messages.home.seo;
    const og = locales[locale].og;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: socialDescription },
        { property: "og:site_name", content: "Rofoundry" },
        { property: "og:locale", content: og },
        ...Object.values(locales)
          .filter((other) => other.og !== og)
          .map((other) => ({ property: "og:locale:alternate", content: other.og })),
        { property: "og:type", content: "website" },
        { property: "og:url", content: homeUrl(locale) },
        { property: "og:image", content: IMAGE },
        { property: "og:image:type", content: "image/jpeg" },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { property: "og:image:alt", content: imageAlt },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: socialDescription },
        { name: "twitter:image", content: IMAGE },
        { name: "twitter:image:alt", content: imageAlt },
      ],
      links: [monoFont],
      scripts: [{ type: "application/ld+json", children: jsonLd(locale, messages) }],
    };
  },
  component: Home,
});

function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <Story />
        <Features />
        <Publish />
        <License />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
