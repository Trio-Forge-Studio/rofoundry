import { questions } from "@/components/home/Faq";
import { localizePath, type Locale, type Messages } from "@/i18n";

export const HOME = "https://rofoundry.com/";
export const IMAGE = `${HOME}og.jpg`;

/** The address of the home page in `locale`: https://rofoundry.com/ or https://rofoundry.com/fr-FR. */
export const homeUrl = (locale: Locale) => new URL(localizePath(locale, "/"), HOME).href;

const publisher = { "@id": `${HOME}#organization` };

/** The structured data of the home page in `locale`, ready for a script tag. */
export function jsonLd(locale: Locale, messages: Messages) {
  const url = homeUrl(locale);
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        ...publisher,
        name: "Trio Forge Studio",
        url: HOME,
        logo: `${HOME}favicon-512.png`,
      },
      { "@type": "WebSite", name: "Rofoundry", url: HOME, publisher },
      {
        "@type": "SoftwareApplication",
        name: "Rofoundry",
        operatingSystem: "Windows",
        applicationCategory: "DeveloperApplication",
        publisher,
        description: messages.home.seo.description,
        image: IMAGE,
        url,
        inLanguage: messages.tag,
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        inLanguage: messages.tag,
        mainEntity: questions(messages).map(({ question, answer }) => ({
          "@type": "Question",
          name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    ],
  }).replaceAll("<", "\\u003c");
}
