import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { CircleCheckIcon } from "lucide-react";
import { useState } from "react";
import { auth } from "@/auth";
import { localeOfParam, localizePath, useLocaleParams, useLocalePath, useMessages } from "@/i18n";
import { Alert, AuthForm, Email, Password, Resend } from "@/AuthForm";
import { Split } from "@/components/Split";
import { safeNext } from "@/next-path";

export const Route = createFileRoute("/{-$locale}/_auth/sign-in")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    next?: string | undefined;
    verified?: string | undefined;
    error?: string | undefined;
    email?: string | undefined;
  } => ({
    next: safeNext(search.next),
    email: typeof search.email === "string" ? search.email : undefined,
    verified: typeof search.verified === "string" ? search.verified : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  beforeLoad: ({ context, search, params }) => {
    if (context.session) {
      const account = localizePath(localeOfParam(params.locale), "/account");
      throw redirect({ href: search.next ?? account, replace: true });
    }
  },
  component: SignIn,
});

function SignIn() {
  const localeParams = useLocaleParams();
  const localePath = useLocalePath();
  const m = useMessages().auth.signIn;
  const [unverified, setUnverified] = useState("");
  const search = Route.useSearch();
  return (
    <Split
      title={m.heading}
      lead={
        <p>
          {m.newHere}{" "}
          <Link to="/{-$locale}/sign-up" params={localeParams} search={{ next: search.next }}>
            {m.createAccount}
          </Link>
        </p>
      }
    >
      {search.error !== undefined ? (
        <div className="mb-6">
          <Alert>{m.invalidLink}</Alert>
        </div>
      ) : (
        search.verified === "1" && (
          <p role="status" className="mb-6 flex items-center gap-2 font-semibold text-success">
            <CircleCheckIcon className="size-5" aria-hidden="true" />
            {m.verified}
          </p>
        )
      )}
      <AuthForm
        defaultValues={{ email: search.email ?? "", currentPassword: "" }}
        submit={m.submit}
        action={async ({ email, currentPassword }) => {
          const { error } = await auth.signIn.email({ email, password: currentPassword });
          // A full load renders the destination on the server with the new session cookie.
          if (!error) location.replace(search.next ?? localePath("/account"));
          setUnverified(error?.code === "EMAIL_NOT_VERIFIED" ? email : "");
          return error;
        }}
      >
        {(Field) => (
          <>
            <Field name="email">{(field) => <Email field={field} />}</Field>
            <Field name="currentPassword">{(field) => <Password field={field} recovery />}</Field>
          </>
        )}
      </AuthForm>
      {unverified && (
        <div className="mt-4">
          <Resend email={unverified} next={search.next} />
        </div>
      )}
    </Split>
  );
}
