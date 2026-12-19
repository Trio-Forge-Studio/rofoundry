import { createFileRoute } from "@tanstack/react-router";

import { LegalPage, legalHead } from "@/components/LegalPage";
import { localeOfParam, messagesFor, useLocale, useMessages } from "@/i18n";
import { TermsEn } from "@/legal/TermsEn";
import { TermsFr } from "@/legal/TermsFr";

export const Route = createFileRoute("/{-$locale}/terms-of-service")({
  head: ({ params }) => {
    const locale = localeOfParam(params.locale);
    return legalHead(locale, messagesFor(locale).legal.terms, "/terms-of-service");
  },
  component: TermsPage,
});

const bodies = { en: TermsEn, fr: TermsFr };

function TermsPage() {
  const Body = bodies[useLocale()];
  return (
    <LegalPage title={useMessages().legal.terms.title} updated="2026-12-19">
      <Body />
    </LegalPage>
  );
}
