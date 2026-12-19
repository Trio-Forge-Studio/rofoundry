import { Outlet, createFileRoute, notFound } from "@tanstack/react-router";

import { localeOfParam, localeParam } from "@/i18n";

// Every page sits under an optional locale prefix: none for English, /fr-FR for French.
export const Route = createFileRoute("/{-$locale}")({
  beforeLoad: ({ params }) => {
    if (params.locale !== undefined && params.locale !== localeParam(localeOfParam(params.locale)))
      throw notFound();
  },
  component: Outlet,
});
