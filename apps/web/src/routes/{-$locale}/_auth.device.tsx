import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { auth } from "@/auth";
import { useMessages, type Messages } from "@/i18n";
import { Alert, AuthForm } from "@/AuthForm";
import { Split } from "@/components/Split";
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

const invalid = (messages: Messages): State => ({
  kind: "invalid",
  message: messages.auth.device.invalid,
});

async function checkCode(code: string, messages: Messages): Promise<State> {
  if (!code) return { kind: "needs-code" };
  const invalidCode = invalid(messages);
  const { data } = await auth.device({ query: { user_code: code } });
  if (data?.client_id !== "rofoundry-desktop") return invalidCode;
  if (data.status === "approved" || data.status === "denied") return { kind: data.status };
  if (data.status !== "pending") return invalidCode;
  return { kind: "review", code };
}

function Device() {
  const messages = useMessages();
  const { connectionError } = messages.common;
  const m = messages.auth.device;
  const { user } = Route.useRouteContext();
  const { user_code: userCode } = Route.useSearch();
  const [state, setState] = useState<State>(
    userCode ? { kind: "checking" } : { kind: "needs-code" },
  );
  useEffect(() => {
    if (!userCode) return;
    void checkCode(userCode, messages).then(setState, () =>
      setState({ kind: "invalid", message: connectionError }),
    );
  }, [userCode, messages, connectionError]);

  async function decide(action: "approve" | "deny") {
    if (state.kind !== "review") return;
    setState({ ...state, kind: "deciding" });
    try {
      const session = await getSession();
      if (session?.user.id !== user.id) {
        setState({
          kind: "invalid",
          message: m.accountChanged,
        });
        return;
      }
      const result = await auth.device[action]({ userCode: state.code });
      if (result.error) return setState(invalid(messages));
      setState({ kind: action === "approve" ? "approved" : "denied" });
    } catch {
      setState({ kind: "invalid", message: connectionError });
    }
  }

  if (state.kind === "approved" || state.kind === "denied") {
    const { title, lead } = m[state.kind];
    return <Split title={title} lead={<p>{lead}</p>} />;
  }
  const account = <p>{m.signedInAs(user.email)}</p>;
  if (state.kind === "review" || state.kind === "deciding") {
    const half = Math.ceil(state.code.length / 2);
    return (
      <Split title={[state.code.slice(0, half), state.code.slice(half)]} lead={account}>
        <h2 className="text-[2.2rem]">{m.heading}</h2>
        <p className="mt-4">{m.warning}</p>
        <fieldset className="mt-8 flex min-w-0 gap-3" disabled={state.kind === "deciding"}>
          <Button type="button" onClick={() => void decide("approve")}>
            {m.approve}
          </Button>
          <Button variant="secondary" type="button" onClick={() => void decide("deny")}>
            {m.deny}
          </Button>
        </fieldset>
      </Split>
    );
  }
  return (
    <Split title={m.heading} lead={account}>
      {state.kind === "checking" && <Spinner label={m.checking} />}
      {state.kind === "invalid" && (
        <div className="mb-6">
          <Alert>{state.message}</Alert>
        </div>
      )}
      {(state.kind === "needs-code" || state.kind === "invalid") && (
        <AuthForm
          defaultValues={{ code: "" }}
          submit={m.submit}
          action={async ({ code }) => {
            setState(await checkCode(normalize(code), messages));
            return null;
          }}
        >
          {(Field) => (
            <Field name="code">
              {(field) => (
                <Label>
                  {m.code}
                  <Input
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    autoComplete="one-time-code"
                    className="h-[3.25rem]"
                    required
                  />
                </Label>
              )}
            </Field>
          )}
        </AuthForm>
      )}
    </Split>
  );
}
