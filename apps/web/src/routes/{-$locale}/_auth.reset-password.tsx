import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { auth } from "@/auth";
import { Alert, AuthForm, Password } from "@/AuthForm";
import { buttonVariants } from "@/components/ui/button";
import { useLocaleParams, useMessages } from "@/i18n";

export const Route = createFileRoute("/{-$locale}/_auth/reset-password")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string | undefined; error?: string | undefined } => ({
    token: typeof search.token === "string" ? search.token : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const localeParams = useLocaleParams();
  const { auth: messages } = useMessages();
  const m = messages.resetPassword;
  const [changed, setChanged] = useState(false);
  const { token, error } = Route.useSearch();
  if (!token || error !== undefined)
    return (
      <>
        <h1>{m.heading}</h1>
        <Alert>{m.invalidLink}</Alert>
        <Link
          className="text-primary hover:text-foreground"
          to="/{-$locale}/forgot-password"
          params={localeParams}
        >
          {m.requestLink}
        </Link>
      </>
    );
  if (changed)
    return (
      <>
        <h1>{m.doneHeading}</h1>
        <p role="status">{m.done}</p>
        <Link className={buttonVariants()} to="/{-$locale}/sign-in" params={localeParams}>
          {m.signIn}
        </Link>
      </>
    );
  return (
    <>
      <h1>{m.heading}</h1>
      <AuthForm
        defaultValues={{ password: "", confirm: "" }}
        submit={m.submit}
        action={async ({ password: newPassword }) => {
          const result = await auth.resetPassword({ token, newPassword });
          if (!result.error) setChanged(true);
          return result.error;
        }}
      >
        {(Field) => (
          <>
            <Field name="password">
              {(field) => <Password field={field} label={messages.newPassword} />}
            </Field>
            <Field
              name="confirm"
              validators={{
                onChangeListenTo: ["password"],
                onDynamic: ({ value, fieldApi }) =>
                  value !== fieldApi.form.getFieldValue("password")
                    ? messages.passwordsDiffer
                    : undefined,
              }}
            >
              {(field) => <Password field={field} label={messages.confirmPassword} />}
            </Field>
          </>
        )}
      </AuthForm>
    </>
  );
}
