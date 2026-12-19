import { createFileRoute } from "@tanstack/react-router";

import { LegalPage, legalHead } from "@/components/LegalPage";
import { localeOfParam, messagesFor, useLocale, useMessages } from "@/i18n";
import { PrivacyEn } from "@/legal/PrivacyEn";
import { PrivacyFr } from "@/legal/PrivacyFr";

export const Route = createFileRoute("/{-$locale}/privacy-policy")({
  head: ({ params }) => {
    const locale = localeOfParam(params.locale);
    return legalHead(locale, messagesFor(locale).legal.privacy, "/privacy-policy");
  },
  component: PrivacyPage,
});

const bodies = { en: PrivacyEn, fr: PrivacyFr };

function PrivacyPage() {
  const Body = bodies[useLocale()];
  return (
    <LegalPage title={useMessages().legal.privacy.title} updated="2026-12-19">
      <Body />
    </LegalPage>
  );
}
