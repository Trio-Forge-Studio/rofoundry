import { createFileRoute } from "@tanstack/react-router";

import { localeOfParam, messagesFor } from "@/i18n";

export const Route = createFileRoute("/{-$locale}/_auth")({
  head: ({ params }) => ({
    meta: [
      { title: messagesFor(localeOfParam(params.locale)).auth.title },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
});
