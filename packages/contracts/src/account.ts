import * as Schema from "effect/Schema";
import { Rpc, RpcMiddleware } from "effect/rpc";

export const AccountUser = Schema.Struct({ email: Schema.String, name: Schema.String });
export type AccountUser = typeof AccountUser.Type;

/** `unavailable` means the build names no cloud origin, so it cannot sign in. */
export const AccountStatus = Schema.Union([
  Schema.Struct({ state: Schema.Literal("unavailable") }),
  Schema.Struct({ state: Schema.Literal("signedOut") }),
  Schema.Struct({ state: Schema.Literal("signedIn"), user: AccountUser }),
]);
export type AccountStatus = typeof AccountStatus.Type;

export const AccountSignInStep = Schema.Union([
  Schema.Struct({
    step: Schema.Literal("code"),
    userCode: Schema.String,
    url: Schema.String,
    opened: Schema.Boolean,
  }),
  Schema.Struct({ step: Schema.Literal("signedIn"), user: AccountUser }),
]);
export type AccountSignInStep = typeof AccountSignInStep.Type;

export const AccountFailure = Schema.Literals([
  "unavailable",
  "offline",
  "denied",
  "expired",
  "storage",
  "failed",
]);
export type AccountFailure = typeof AccountFailure.Type;

export class AccountError extends Schema.TaggedError<AccountError>()("AccountError", {
  reason: AccountFailure,
}) {}

/**
 * `notRequired` is a build that names no license key. `offline` means the Worker cannot be
 * reached and this device holds no license that is still valid.
 */
export const LicenseStatus = Schema.Union([
  Schema.Struct({ state: Schema.Literals(["notRequired", "licensed", "signedOut", "offline"]) }),
  Schema.Struct({ state: Schema.Literal("unlicensed"), purchaseUrl: Schema.String }),
]);
export type LicenseStatus = typeof LicenseStatus.Type;

export class LicenseRequired extends Schema.TaggedError<LicenseRequired>()("LicenseRequired", {}) {}

/** Fails a call with `LicenseRequired` unless the hub holds a valid license. */
export class Licensed extends RpcMiddleware.Service<Licensed>()("@rofoundry/contracts/Licensed", {
  error: LicenseRequired,
}) {}

/** The calls that work without a license: they are how a hub gets one. */
export const accountCalls = [
  Rpc.make("accountStatus", { success: AccountStatus, error: AccountError }),
  Rpc.make("accountSignIn", { stream: true, success: AccountSignInStep, error: AccountError }),
  Rpc.make("accountSignOut", { error: AccountError }),
  Rpc.make("watchLicense", { stream: true, success: LicenseStatus }),
  Rpc.make("checkLicense", { success: LicenseStatus }),
  // Opens the page that sells the license. False when the browser did not open.
  Rpc.make("openLicensePage", { success: Schema.Boolean }),
] as const;
