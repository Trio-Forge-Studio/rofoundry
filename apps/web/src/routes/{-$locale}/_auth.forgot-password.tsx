import { Link, createFileRoute } from "@tanstack/react-router";
import { auth } from "@/auth";
import { AuthForm, Email } from "@/AuthForm";
import { useLocaleParams } from "@/i18n";

export const Route = createFileRoute("/{-$locale}/_auth/forgot-password")({
  component: ForgotPassword,
});

function ForgotPassword() {
  const localeParams = useLocaleParams();
  return (
    <>
      <h1>Forgot password?</h1>
      <p>Enter the email you use for Rofoundry.</p>
      <AuthForm
        defaultValues={{ email: "" }}
        submit="Send reset link"
        captcha="on-mount"
        done="If you have an account, check your email for a reset link."
        action={async ({ email }, options) => {
          const { error } = await auth.requestPasswordReset(
            {
              email,
              redirectTo: location.origin + "/reset-password",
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
        Back to sign in
      </Link>
    </>
  );
}
