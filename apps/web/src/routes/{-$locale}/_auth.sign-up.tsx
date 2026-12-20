import { Link, createFileRoute, redirect } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";
import { useState } from "react";

import { auth, verificationURL } from "@/auth";
import {
  localeOfParam,
  localizePath,
  useLocale,
  useLocaleParams,
  useLocalePath,
  useMessages,
} from "@/i18n";
import { AuthForm, Email, Name, Password, Resend } from "@/AuthForm";
import { safeNext } from "@/next-path";

export const Route = createFileRoute("/{-$locale}/_auth/sign-up")({
  // An invitation fills in the address it was sent to.
  validateSearch: (
    search: Record<string, unknown>,
  ): { next?: string | undefined; email?: string | undefined } => ({
    next: safeNext(search.next),
    email: typeof search.email === "string" ? search.email : undefined,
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
  const localePath = useLocalePath();
  const m = useMessages().auth.signUp;
  const [address, setAddress] = useState("");
  const { next, email: invited } = Route.useSearch();
  const signIn = (
    <p>
      {m.haveAccount}{" "}
      <Link
        className="font-medium text-primary hover:underline"
        to="/{-$locale}/sign-in"
        params={localeParams}
        search={{ next }}
      >
        {m.signIn}
      </Link>
    </p>
  );
  if (address)
    return (
      <>
        <h1>{m.checkEmail}</h1>
        <p role="status">{m.sent(address)}</p>
        <Resend email={address} next={next} />
        {signIn}
      </>
    );
  return (
    <>
      <header className="mb-2 grid gap-3">
        <h1>{m.heading}</h1>
        {signIn}
      </header>
      <AuthForm
        defaultValues={{ name: "", email: invited ?? "", password: "" }}
        submit={
          <>
            {m.submit} <ArrowRightIcon aria-hidden="true" />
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
        {m.acceptTerms(
          <a key="terms" href={localePath("/terms-of-service")}>
            {m.termsOfService}
          </a>,
          <a key="privacy" href={localePath("/privacy-policy")}>
            {m.privacyPolicy}
          </a>,
        )}
      </p>
    </>
  );
}
