import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowRightIcon, CircleCheckIcon } from "lucide-react";
import { useState } from "react";
import { auth } from "@/auth";
import { localeOfParam, localizePath, useLocaleParams } from "@/i18n";
import { Alert, AuthForm, Email, Password, Resend } from "@/AuthForm";
import { safeNext } from "@/next-path";

export const Route = createFileRoute("/{-$locale}/_auth/sign-in")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { next?: string | undefined; verified?: string | undefined; error?: string | undefined } => ({
    next: safeNext(search.next),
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
  const [unverified, setUnverified] = useState("");
  const search = Route.useSearch();
  return (
    <>
      <header className="mb-2 grid gap-3">
        <h1>Welcome back</h1>
        <p>
          New to Rofoundry?{" "}
          <Link
            className="font-medium text-primary hover:underline"
            to="/{-$locale}/sign-up"
            params={localeParams}
            search={{ next: search.next }}
          >
            Create an account
          </Link>
        </p>
      </header>
      {search.error !== undefined ? (
        <Alert>This verification link is invalid or has expired. Sign in to request another.</Alert>
      ) : (
        search.verified === "1" && (
          <p role="status" className="flex items-center gap-2 text-[#79d6ac]">
            <CircleCheckIcon className="size-5" aria-hidden="true" />
            Email verified
          </p>
        )
      )}
      <AuthForm
        defaultValues={{ email: "", currentPassword: "" }}
        submit={
          <>
            Sign in <ArrowRightIcon aria-hidden="true" />
          </>
        }
        action={async ({ email, currentPassword }) => {
          const { error } = await auth.signIn.email({ email, password: currentPassword });
          // A full load renders the destination on the server with the new session cookie.
          if (!error) location.replace(search.next ?? "/account");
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
      {unverified && <Resend email={unverified} next={search.next} />}
    </>
  );
}
