import { Link, createFileRoute } from "@tanstack/react-router";
import { auth } from "@/auth";
import { AuthForm, Email } from "@/AuthForm";
import { Split } from "@/components/Split";
import { useLocaleParams, useLocalePath, useMessages } from "@/i18n";

export const Route = createFileRoute("/{-$locale}/_auth/forgot-password")({
  component: ForgotPassword,
});

function ForgotPassword() {
  const localeParams = useLocaleParams();
  const localePath = useLocalePath();
  const m = useMessages().auth.forgotPassword;
  return (
    <Split title={m.heading} lead={<p>{m.intro}</p>}>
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
        className="mt-6 inline-block font-bold text-primary hover:underline"
        to="/{-$locale}/sign-in"
        params={localeParams}
      >
        {m.back}
      </Link>
    </Split>
  );
}
