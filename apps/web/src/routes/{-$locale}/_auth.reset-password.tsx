import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { auth } from "@/auth";
import { AuthForm, Password } from "@/AuthForm";
import { Split } from "@/components/Split";
import { buttonVariants } from "@/components/ui/button";
import { useLocaleParams, useMessages } from "@/i18n";
import { cn } from "@/lib/utils";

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
      <Split
        title={m.heading}
        lead={<p role="alert">{m.invalidLink}</p>}
        action={
          <Link
            className={cn(buttonVariants(), "key-big")}
            to="/{-$locale}/forgot-password"
            params={localeParams}
          >
            {m.requestLink}
          </Link>
        }
      />
    );
  if (changed)
    return (
      <Split
        title={m.doneHeading}
        lead={<p>{m.done}</p>}
        action={
          <Link
            className={cn(buttonVariants(), "key-big")}
            to="/{-$locale}/sign-in"
            params={localeParams}
          >
            {m.signIn}
          </Link>
        }
      />
    );
  return (
    <Split title={m.heading}>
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
    </Split>
  );
}
