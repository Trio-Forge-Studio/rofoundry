import { Link, createFileRoute } from "@tanstack/react-router";
import { auth } from "@/auth";
import { AuthForm, Email } from "@/AuthForm";
import { useLocaleParams, useLocalePath, useMessages } from "@/i18n";

export const Route = createFileRoute("/{-$locale}/_auth/forgot-password")({
  component: ForgotPassword,
});

function ForgotPassword() {
  const localeParams = useLocaleParams();
  const localePath = useLocalePath();
  const m = useMessages().auth.forgotPassword;
  return (
    <>
      <h1>{m.heading}</h1>
      <p>{m.intro}</p>
      <AuthForm
        defaultValues={{ email: "" }}
        submit={m.submit}
        captcha="on-mount"
        done={m.done}
        action={async ({ email }, options) => {
          const { error } = await auth.requestPasswordReset(
            {
              email,
              redirectTo: location.origin + localePath("/reset-password"),
            },
            options,
          );
          return error?.status === 502 ? null : error;
        }}
      >
        {(Field) => <Field name="email">{(field) => <Email field={field} />}</Field>}
      </AuthForm>
      <Link
        className="text-primary hover:text-foreground"
        to="/{-$locale}/sign-in"
        params={localeParams}
      >
        {m.back}
      </Link>
    </>
  );
}
