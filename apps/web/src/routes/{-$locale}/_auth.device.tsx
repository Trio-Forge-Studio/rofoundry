import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { auth } from "@/auth";
import { useMessages } from "@/i18n";
import { Alert, AuthForm } from "@/AuthForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { getSession } from "@/session";

const normalize = (value: string) => value.replace(/[\s-]/g, "").toUpperCase();

export const Route = createFileRoute("/{-$locale}/_auth/device")({
  validateSearch: (search: Record<string, unknown>): { user_code?: string | undefined } => ({
    user_code: typeof search.user_code === "string" ? normalize(search.user_code) : undefined,
  }),
  beforeLoad: ({ context, location, params }) => {
    if (!context.session)
      throw redirect({ to: "/{-$locale}/sign-in", params, search: { next: location.href } });
    return { user: context.session.user };
  },
  component: Device,
});

type State =
  | { kind: "checking" }
  | { kind: "needs-code" }
  | { kind: "review" | "deciding"; code: string }
  | { kind: "approved" | "denied" }
  | { kind: "invalid"; message: string };

const invalid = {
  kind: "invalid",
  message: "This code is invalid or has expired. Request a new code in Rofoundry.",
} as const;

async function checkCode(code: string): Promise<State> {
  if (!code) return { kind: "needs-code" };
  const { data } = await auth.device({ query: { user_code: code } });
  if (data?.client_id !== "rofoundry-desktop") return invalid;
  if (data.status === "approved" || data.status === "denied") return { kind: data.status };
  if (data.status !== "pending") return invalid;
  return { kind: "review", code };
}

function Device() {
  const { connectionError } = useMessages().common;
  const { user } = Route.useRouteContext();
  const { user_code: userCode } = Route.useSearch();
  const [state, setState] = useState<State>(
    userCode ? { kind: "checking" } : { kind: "needs-code" },
  );
  useEffect(() => {
    if (!userCode) return;
    void checkCode(userCode).then(setState, () =>
      setState({ kind: "invalid", message: connectionError }),
    );
  }, [userCode, connectionError]);

  async function decide(action: "approve" | "deny") {
    if (state.kind !== "review") return;
    setState({ ...state, kind: "deciding" });
    try {
      const session = await getSession();
      if (session?.user.id !== user.id) {
        setState({
          kind: "invalid",
          message: "Your account changed. Sign in again and check the code.",
        });
        return;
      }
      const result = await auth.device[action]({ userCode: state.code });
      setState(result.error ? invalid : { kind: action === "approve" ? "approved" : "denied" });
    } catch {
      setState({ kind: "invalid", message: connectionError });
    }
  }

  return (
    <>
      <h1>Connect a device</h1>
      {state.kind === "checking" && <Spinner label="Checking the code" />}
      {state.kind === "approved" && <p role="status">Device approved. Return to Rofoundry.</p>}
      {state.kind === "denied" && <p role="status">Device denied. You can close this page.</p>}
      {state.kind === "invalid" && <Alert>{state.message}</Alert>}
      {(state.kind === "needs-code" || state.kind === "invalid") && (
        <AuthForm
          defaultValues={{ code: "" }}
          submit="Check code"
          action={async ({ code }) => {
            setState(await checkCode(normalize(code)));
            return null;
          }}
        >
          {(Field) => (
            <Field name="code">
              {(field) => (
                <Label>
                  Device code
                  <Input
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    autoComplete="one-time-code"
                    required
                  />
                </Label>
              )}
            </Field>
          )}
        </AuthForm>
      )}
      {(state.kind === "review" || state.kind === "deciding") && (
        <>
          <p>Signed in as {user.email}</p>
          <strong className="bg-muted p-4 text-center font-mono text-[length:clamp(1.7rem,8vw,2.25rem)] font-medium tracking-widest text-primary">
            {state.code}
          </strong>
          <p>
            Approve only if you started this sign-in and the code matches the one in your Rofoundry
            desktop app.
          </p>
          <fieldset className="grid min-w-0 grid-cols-2 gap-4" disabled={state.kind === "deciding"}>
            <Button type="button" onClick={() => void decide("approve")}>
              Approve
            </Button>
            <Button variant="secondary" type="button" onClick={() => void decide("deny")}>
              Deny
            </Button>
          </fieldset>
        </>
      )}
    </>
  );
}
