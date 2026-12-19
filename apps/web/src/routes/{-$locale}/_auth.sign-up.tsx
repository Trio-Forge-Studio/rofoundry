import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { auth, verificationURL } from "@/auth";
import { localeOfParam, localizePath, useLocale, useLocaleParams } from "@/i18n";
import { AuthForm, Email, Name, Password, Resend } from "@/AuthForm";
import { safeNext } from "@/next-path";

export const Route = createFileRoute("/{-$locale}/_auth/sign-up")({
  validateSearch: (search: Record<string, unknown>): { next?: string | undefined } => ({
    next: safeNext(search.next),
  }),
  beforeLoad: ({ context, search, params }) => {
    if (context.session) {
      const account = localizePath(localeOfParam(params.locale), "/account");
      throw redirect({ href: search.next ?? account, replace: true });
    }
  },
  component: SignUp,
});

function SignUp() {
  const localeParams = useLocaleParams();
  const locale = useLocale();
  const [address, setAddress] = useState("");
  const { next } = Route.useSearch();
  const signIn = (
    <p>
      Already have an account?{" "}
      <Link
        className="font-medium text-primary hover:underline"
        to="/{-$locale}/sign-in"
        params={localeParams}
        search={{ next }}
      >
        Sign in
      </Link>
    </p>
  );
  if (address)
    return (
      <>
        <h1>Check your email</h1>
        <p role="status">Open the link we sent to {address} to verify your email.</p>
        <Resend email={address} next={next} />
        {signIn}
      </>
    );
  return (
    <>
      <header className="mb-2 grid gap-3">
        <h1>Create an account</h1>
        {signIn}
      </header>
      <AuthForm
        defaultValues={{ name: "", email: "", password: "" }}
        submit={
          <>
            Create account <ArrowRightIcon aria-hidden="true" />
          </>
        }
        captcha="on-mount"
        action={async ({ name, email, password }, options) => {
          const { error } = await auth.signUp.email(
            { name: name.trim(), email, password, callbackURL: verificationURL(locale, next) },
            options,
          );
          if (!error) setAddress(email);
          return error;
        }}
      >
        {(Field) => (
          <>
            <Field name="name">{(field) => <Name field={field} />}</Field>
            <Field name="email">{(field) => <Email field={field} />}</Field>
            <Field name="password">{(field) => <Password field={field} />}</Field>
          </>
        )}
      </AuthForm>
      <p className="text-sm! [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-3 [&_a:hover]:text-primary">
        By creating an account, you accept the <a href="/terms-of-service">Terms of Service</a> and
        the <a href="/privacy-policy">Privacy Policy</a>.
      </p>
    </>
  );
}
