import { Link, createFileRoute, redirect } from "@tanstack/react-router";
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
import { Split } from "@/components/Split";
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
      <Link to="/{-$locale}/sign-in" params={localeParams} search={{ next }}>
        {m.signIn}
      </Link>
    </p>
  );
  if (address)
    return (
      <Split
        title={m.checkEmail}
        lead={
          <div className="grid gap-2">
            <p>{m.sent(address)}</p>
            {signIn}
          </div>
        }
        action={<Resend email={address} next={next} />}
      />
    );
  return (
    <Split title={m.heading} lead={signIn}>
      <AuthForm
        defaultValues={{ name: "", email: invited ?? "", password: "" }}
        submit={m.submit}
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
      <p className="mt-5 text-sm text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-3 [&_a:hover]:text-primary">
        {m.acceptTerms(
          <a key="terms" href={localePath("/terms-of-service")}>
            {m.termsOfService}
          </a>,
          <a key="privacy" href={localePath("/privacy-policy")}>
            {m.privacyPolicy}
          </a>,
        )}
      </p>
    </Split>
  );
}
