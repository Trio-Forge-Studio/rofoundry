import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { AccountFailure, LicenseStatus } from "@rofoundry/contracts";
import * as Exit from "effect/Exit";
import { Check, Copy, LoaderCircle, RefreshCw } from "lucide-react";
import { useState } from "react";

import { reason, signOutAtom, useAccountUser, useSignIn } from "./Account.tsx";
import { Anvil } from "./Anvil.tsx";
import { checkLicenseAtom, openLicensePageAtom, updateAtom } from "./atoms.ts";
import { useMessages } from "./i18n/runtime.ts";
import { WebLink } from "./WebLink.tsx";

const heading = "mb-6 text-[28px] leading-tight font-semibold tracking-tight";
const lead = "-mt-4 mb-6 text-[15px] leading-6 text-muted";
const Busy = () => <LoaderCircle size={14} className="motion-safe:animate-spin" />;

/** The whole window while the hub holds no license: sign in, get a license, or reconnect. */
export function LicenseGate({ status }: { readonly status: LicenseStatus }) {
  const t = useMessages().workspace;
  const update = useAtomValue(updateAtom);
  return (
    <div className="flex h-full flex-col text-sm">
      <header className="titlebar">
        <div className="brand">
          <Anvil dev={import.meta.env.DEV} size={20} />
          <span>Rofoundry</span>
        </div>
        {update.status === "ready" && (
          <button
            className="toolbar ml-auto text-ember"
            title={t.install(update.version)}
            onClick={() => window.rofoundry.restartUpdate()}
          >
            <RefreshCw size={15} /> {t.restart}
          </button>
        )}
      </header>
      <main className="flex flex-1 flex-col items-center overflow-y-auto px-6 py-8 text-center">
        <div className="my-auto flex w-full max-w-md flex-col items-center pb-10">
          <Anvil dev={import.meta.env.DEV} size={44} />
          <div className="h-5" />
          {status.state === "unlicensed" ? (
            <Unlicensed url={status.purchaseUrl} />
          ) : status.state === "offline" ? (
            <Offline />
          ) : (
            <SignedOut />
          )}
        </div>
      </main>
    </div>
  );
}

function SignedOut() {
  const messages = useMessages();
  const t = messages.workspace.license;
  const account = messages.settings.accountPage;
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<AccountFailure | null>(null);
  const finish = (failure: AccountFailure | null) => {
    setAttempt(0);
    setError(failure);
  };
  return (
    <>
      <h1 className={heading}>{t.signInTitle}</h1>
      {error && (
        <p role="alert" className="mb-4 text-danger">
          {account.errors[error]}
        </p>
      )}
      {attempt ? (
        <Approval key={attempt} finish={finish} />
      ) : (
        <button
          className="primary"
          onClick={() => {
            setError(null);
            setAttempt((value) => value + 1);
          }}
        >
          {account.signIn}
        </button>
      )}
    </>
  );
}

function Approval({ finish }: { finish: (failure: AccountFailure | null) => void }) {
  const t = useMessages().settings.accountPage;
  const step = useSignIn(finish);
  const [copied, setCopied] = useState(false);
  if (!step)
    return (
      <p role="status" className="flex items-center gap-2 text-muted">
        <Busy />
        {t.checking}
      </p>
    );
  return (
    <div className="w-full rounded-xl border border-line bg-panel/50 p-5 text-left">
      <strong>{t.code}</strong>
      <span className="mt-1 block font-mono text-2xl font-semibold tracking-widest select-text">
        {step.userCode}
      </span>
      <p className="mt-3 text-[13px] leading-5 text-muted">
        {step.opened ? t.opened : t.openManually}
      </p>
      <p className="mt-1 font-mono text-[13px] break-all text-muted select-text">
        <WebLink href={step.url} className="hover:underline" />
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          className="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(step.url);
            setCopied(true);
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? t.copied : t.copyLink}
        </button>
        <button className="secondary" onClick={() => finish(null)}>
          {t.cancel}
        </button>
        <span role="status" className="ml-auto flex items-center gap-2 text-[13px] text-muted">
          <Busy />
          {t.waiting}
        </span>
      </div>
    </div>
  );
}

function Unlicensed({ url }: { readonly url: string }) {
  const messages = useMessages();
  const t = messages.workspace.license;
  const account = messages.settings.accountPage;
  const user = useAccountUser();
  const open = useAtomSet(openLicensePageAtom, { mode: "promiseExit" });
  const check = useAtomSet(checkLicenseAtom, { mode: "promiseExit" });
  const signOut = useAtomSet(signOutAtom, { mode: "promiseExit" });
  const [busy, setBusy] = useState<"check" | "signOut">();
  const [error, setError] = useState<AccountFailure | null>(null);
  const run = async (action: "check" | "signOut") => {
    setBusy(action);
    setError(null);
    const exit: Exit.Exit<unknown, unknown> = await (action === "check" ? check() : signOut());
    if (Exit.isFailure(exit)) setError(reason(exit.cause));
    setBusy(undefined);
  };
  return (
    <>
      <h1 className={heading}>{t.missingTitle}</h1>
      {user && <p className={lead + " select-text"}>{user.email}</p>}
      {error && (
        <p role="alert" className="mb-4 text-danger">
          {account.errors[error]}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <button className="primary" onClick={() => void open()}>
          {t.openAccount}
        </button>
        <button className="secondary" disabled={!!busy} onClick={() => void run("check")}>
          {busy === "check" && <Busy />}
          {account.checkAgain}
        </button>
        <button className="secondary" disabled={!!busy} onClick={() => void run("signOut")}>
          {busy === "signOut" && <Busy />}
          {busy === "signOut" ? account.signingOut : account.signOut}
        </button>
      </div>
      <p className="mt-6 font-mono text-[13px] break-all text-muted select-text">
        <WebLink href={url} className="hover:underline" />
      </p>
    </>
  );
}

function Offline() {
  const t = useMessages().workspace;
  const check = useAtomSet(checkLicenseAtom, { mode: "promiseExit" });
  const [busy, setBusy] = useState(false);
  return (
    <>
      <h1 className={heading}>{t.license.offlineTitle}</h1>
      <p className={lead}>{t.license.offlineBody}</p>
      <button
        className="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await check();
          setBusy(false);
        }}
      >
        {busy && <Busy />}
        {t.tryAgain}
      </button>
    </>
  );
}
