import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { auth } from "@/auth";
import { Alert, AuthForm, Password } from "@/AuthForm";
import { buttonVariants } from "@/components/ui/button";

export const Route = createFileRoute("/_auth/reset-password")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string | undefined; error?: string | undefined } => ({
    token: typeof search.token === "string" ? search.token : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const [changed, setChanged] = useState(false);
  const { token, error } = Route.useSearch();
  if (!token || error !== undefined)
    return (
      <>
        <h1>Reset password</h1>
        <Alert>This link is invalid or has expired.</Alert>
        <Link className="text-primary hover:text-foreground" to="/forgot-password">
          Request a new link
        </Link>
      </>
    );
  if (changed)
    return (
      <>
        <h1>Password reset</h1>
        <p role="status">You can now sign in with your new password.</p>
        <Link className={buttonVariants()} to="/sign-in">
          Sign in
        </Link>
      </>
    );
  return (
    <>
      <h1>Reset password</h1>
      <AuthForm
        defaultValues={{ password: "", confirm: "" }}
        submit="Reset password"
        action={async ({ password: newPassword }) => {
          const result = await auth.resetPassword({ token, newPassword });
          if (!result.error) setChanged(true);
          return result.error;
        }}
      >
        {(Field) => (
          <>
            <Field name="password">
              {(field) => <Password field={field} label="New password" />}
            </Field>
            <Field
              name="confirm"
              validators={{
                onChangeListenTo: ["password"],
                onDynamic: ({ value, fieldApi }) =>
                  value !== fieldApi.form.getFieldValue("password")
                    ? "The passwords do not match."
                    : undefined,
              }}
            >
              {(field) => <Password field={field} label="Confirm password" />}
            </Field>
          </>
        )}
      </AuthForm>
    </>
  );
}
