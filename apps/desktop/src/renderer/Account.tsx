import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import { AccountError, type AccountFailure } from "@rofoundry/contracts";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { Check, Copy, LoaderCircle, RefreshCw, UserRound } from "./icons.tsx";
import { useEffect, useState } from "react";
import { Session, licenseAtom, runtime } from "./atoms.ts";
import { useMessages } from "./i18n/runtime.ts";
import { WebLink } from "./WebLink.tsx";
import { Button } from "./ui/button.tsx";
import {
  SettingsDescription,
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsTitle,
} from "./ui/settings.tsx";

// Signing in or out changes the license, so the account is read again with it.
export const accountAtom = runtime.atom((get) => {
  get(licenseAtom);
  return Session.use(({ client }) => client.accountStatus());
});
export const signOutAtom = runtime.fn(() => Session.use(({ client }) => client.accountSignOut()));
// One atom per attempt: unmounting the attempt interrupts the poll on the server.
const signInAttempt = () =>
  runtime
    .atom(Stream.unwrap(Session.useSync(({ client }) => client.accountSignIn())))
    .pipe(Atom.setIdleTTL(0));

const isAccountError = Schema.is(AccountError);
export const reason = (cause: Cause.Cause<unknown>): AccountFailure => {
  const error = Cause.squash(cause);
  return isAccountError(error) ? error.reason : "failed";
};

export function useAccountUser() {
  const status = useAtomValue(accountAtom);
  return AsyncResult.isSuccess(status) && status.value.state === "signedIn"
    ? status.value.user
    : null;
}

export function AccountAvatar({ name, size = 28 }: { name: string | null; size?: number }) {
  const initial = name?.trim().charAt(0).toUpperCase();
  return (
    <span
      className="grid size-(--size) shrink-0 place-items-center rounded-full bg-ember font-semibold text-on-ember"
      style={{ "--size": size + "px" }}
    >
      {initial || <UserRound size={size * 0.55} />}
    </span>
  );
}

export function AccountSettings() {
  const t = useMessages().settings.accountPage;
  const status = useAtomValue(accountAtom);
  const refresh = useAtomRefresh(accountAtom);
  const signOut = useAtomSet(signOutAtom, { mode: "promiseExit" });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountFailure | null>(null);

  const finish = (failure: AccountFailure | null) => {
    setAttempt(0);
    setError(failure);
    if (!failure) refresh();
  };
  const leave = async () => {
    setBusy(true);
    setError(null);
    const exit = await signOut();
    if (Exit.isFailure(exit)) setError(reason(exit.cause));
    refresh();
    setBusy(false);
  };

  const current = AsyncResult.isSuccess(status) ? status.value : undefined;
  const failure = AsyncResult.isFailure(status) ? reason(status.cause) : null;
  return (
    <SettingsPage>
      <SettingsTitle title={t.heading}>
        {failure && (
          <Button disabled={status.waiting} onClick={refresh}>
            <RefreshCw size={14} className={status.waiting ? "animate-spin" : ""} />
            {t.checkAgain}
          </Button>
        )}
      </SettingsTitle>
      {(error ?? failure) && (
        <p role="alert" className="mb-3 text-danger">
          {t.errors[error ?? failure ?? "failed"]}
        </p>
      )}
      {!current ? (
        !failure && (
          <p role="status" className="text-muted">
            {t.checking}
          </p>
        )
      ) : current.state === "unavailable" ? (
        <p className="text-muted">{t.errors.unavailable}</p>
      ) : current.state === "signedIn" ? (
        <SettingsGroup>
          <SettingsRow>
            <div className="flex min-w-0 items-center gap-3">
              <AccountAvatar name={current.user.name} size={32} />
              <div className="min-w-0">
                <strong className="block truncate font-semibold">{current.user.name}</strong>
                <p className="mt-0.5 truncate text-sm text-muted">{current.user.email}</p>
              </div>
            </div>
            <Button disabled={busy} onClick={() => void leave()}>
              {busy && <LoaderCircle size={14} className="animate-spin" />}
              {busy ? t.signingOut : t.signOut}
            </Button>
          </SettingsRow>
        </SettingsGroup>
      ) : attempt ? (
        <SignIn key={attempt} finish={finish} />
      ) : (
        <SettingsGroup>
          <SettingsRow>
            <p className="text-sm text-muted">{t.signedOut}</p>
            <Button
              variant="primary"
              onClick={() => {
                setError(null);
                setAttempt((value) => value + 1);
              }}
            >
              {t.signIn}
            </Button>
          </SettingsRow>
        </SettingsGroup>
      )}
    </SettingsPage>
  );
}

/** One sign-in attempt. It gives the code to show, then calls `finish` with the failure, or null. */
export function useSignIn(finish: (failure: AccountFailure | null) => void) {
  const [source] = useState(signInAttempt);
  const result = useAtomValue(source);
  const step = AsyncResult.isSuccess(result) ? result.value : undefined;
  const failure = AsyncResult.isFailure(result) ? reason(result.cause) : null;
  const done = step?.step === "signedIn";
  useEffect(() => {
    if (done) finish(null);
    else if (failure) finish(failure);
  }, [done, failure, finish]);
  return step?.step === "code" ? step : undefined;
}

export function CopyLink({ url }: { url: string }) {
  const t = useMessages().settings.accountPage;
  const [copied, setCopied] = useState(false);
  return (
    <Button
      onClick={async () => {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {copied ? t.copied : t.copyLink}
    </Button>
  );
}

function SignIn({ finish }: { finish: (failure: AccountFailure | null) => void }) {
  const t = useMessages().settings.accountPage;
  const step = useSignIn(finish);

  return (
    <SettingsGroup>
      {step ? (
        <>
          <SettingsRow wrap>
            <div className="min-w-0">
              <strong className="font-semibold">{t.code}</strong>
              <span className="mt-1 block font-mono text-2xl font-semibold tracking-widest select-text">
                {step.userCode}
              </span>
            </div>
            <Button onClick={() => finish(null)}>{t.cancel}</Button>
          </SettingsRow>
          <SettingsRow>
            <div className="min-w-0">
              <SettingsDescription>{step.opened ? t.opened : t.openManually}</SettingsDescription>
              <SettingsDescription mono>
                <WebLink href={step.url} className="hover:underline" />
              </SettingsDescription>
            </div>
            <CopyLink url={step.url} />
          </SettingsRow>
          <p role="status" className="flex items-center gap-2 px-3 py-2 text-sm text-muted">
            <LoaderCircle size={14} className="animate-spin" />
            {t.waiting}
          </p>
        </>
      ) : (
        <p role="status" className="flex items-center gap-2 px-3 py-2 text-muted">
          <LoaderCircle size={14} className="animate-spin" />
          {t.checking}
        </p>
      )}
    </SettingsGroup>
  );
}
