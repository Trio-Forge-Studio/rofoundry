import process from "node:process";
import { AccountError, Licensed, LicenseRequired, type LicenseStatus } from "@rofoundry/contracts";
import {
  hubProduct,
  LicenseIssued,
  LicenseRefused,
  licensePath,
  sessionDigest,
  verifyLicense,
} from "@rofoundry/contracts/cloud";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { browse, desktopStore, type SessionStore } from "./Account.ts";

export interface LicenseOptions {
  /** The hub asks for a license only when its build names both the Worker and its public key. */
  readonly origin: string | null;
  readonly publicKey: string | null;
  readonly session?: SessionStore | undefined;
  readonly saved?: SessionStore | undefined;
  readonly request?: typeof fetch;
  readonly open?: (url: string) => Effect.Effect<boolean>;
}

/** `until` is when the status lapses unless a new check renews it. */
interface Known {
  readonly status: LicenseStatus;
  readonly until: number;
}
const known = (status: LicenseStatus, until = Infinity): Known => ({ status, until });
const licensed = (until: number) => known({ state: "licensed" }, until);
const notRequired = known({ state: "notRequired" });

const minute = 60_000;
const day = 24 * 60 * minute;
const isIssued = Schema.is(LicenseIssued);
const isRefused = Schema.is(LicenseRefused);

export class License extends Context.Service<
  License,
  {
    /** The current status, then every change. */
    readonly watch: Stream.Stream<LicenseStatus>;
    /** Asks the Worker now. */
    readonly refresh: Effect.Effect<LicenseStatus>;
    /** Whether product calls may run. After a start it waits for the first answer. */
    readonly allowed: Effect.Effect<boolean>;
    /** Opens the page that sells the license. False when the browser did not open. */
    readonly openPage: Effect.Effect<boolean>;
  }
>()("@rofoundry/server/License") {
  static readonly layer = (options: LicenseOptions) =>
    Layer.effect(
      License,
      Effect.gen(function* () {
        const { origin, publicKey, request = fetch, open = browse } = options;
        // A smoke run drives the window and quits, so it runs without an account.
        const required = origin && publicKey && !process.env.ROFOUNDRY_SMOKE_DIR;
        const current = yield* SubscriptionRef.make<Known | null>(required ? null : notRequired);
        const ready = yield* Deferred.make<void>();
        if (!required) yield* Deferred.succeed(ready, undefined);
        const set = (next: Known) =>
          SubscriptionRef.set(current, next).pipe(
            Effect.andThen(Deferred.succeed(ready, undefined)),
            Effect.as(next),
          );

        const session = options.session ?? (origin ? desktopStore(origin) : undefined);
        const saved = options.saved ?? (origin ? desktopStore(origin, "license") : undefined);
        const read = (store: SessionStore) => store.read.pipe(Effect.orElseSucceed(() => null));

        /** When `license` lapses for the session that `token` signs in, or null when it does not hold now. */
        const validUntil = Effect.fnUntraced(function* (license: string, token: string) {
          const claims = yield* Effect.promise(() => verifyLicense(license, publicKey ?? ""));
          const sid = yield* Effect.promise(() => sessionDigest(token));
          const until = (claims?.exp ?? 0) * 1000;
          const holds = claims?.sid === sid && claims.products.includes(hubProduct);
          return holds && until > (yield* Clock.currentTimeMillis) ? until : null;
        });

        const check = Effect.gen(function* () {
          if (!required || !session || !saved) return notRequired;
          const stored = yield* Effect.option(session.read);
          if (Option.isNone(stored)) {
            // A failed read does not say that the user signed out, so nothing saved is removed.
            const held = yield* SubscriptionRef.get(current);
            const now = yield* Clock.currentTimeMillis;
            if (held?.status.state === "licensed" && held.until > now) return held;
            // Signing in again is the way out when the stored session never becomes readable.
            return known({ state: "signedOut" }, now + minute);
          }
          const token = stored.value;
          if (!token) {
            yield* Effect.ignore(saved.remove);
            return known({ state: "signedOut" });
          }
          const reply = yield* Effect.tryPromise({
            try: (signal) =>
              request(origin + licensePath, {
                method: "POST",
                headers: { authorization: "Bearer " + token },
                redirect: "error",
                signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
              }).then(async (response) => ({
                status: response.status,
                body: await response.json().catch(() => null),
              })),
            catch: () => new AccountError({ reason: "offline" }),
          }).pipe(Effect.option);
          if (Option.isSome(reply)) {
            const { status, body } = reply.value;
            // The Worker no longer accepts the session, for example after a fourth machine signed in.
            if (status === 401) {
              yield* Effect.ignore(session.remove);
              yield* Effect.ignore(saved.remove);
              return known({ state: "signedOut" });
            }
            if (status === 403 && isRefused(body)) {
              yield* Effect.ignore(saved.remove);
              return known({ state: "unlicensed", purchaseUrl: body.purchaseUrl });
            }
            if (status === 200 && isIssued(body)) {
              const until = yield* validUntil(body.token, token);
              if (until) {
                yield* Effect.ignore(saved.write(body.token));
                return licensed(until);
              }
            }
          }
          // The Worker gave no usable answer, so the license saved on this device decides.
          const license = yield* read(saved);
          const until = license ? yield* validUntil(license, token) : null;
          return until ? licensed(until) : known({ state: "offline" });
        });
        const lock = yield* Semaphore.make(1);
        // The launcher reads the server's first message as its address and passes nothing to the
        // desktop before it, so the license asks for its tokens only once a client is there.
        const wanted = yield* Deferred.make<void>();
        const want = Deferred.succeed(wanted, undefined);
        const refresh = want.pipe(Effect.andThen(lock.withPermits(1)(Effect.flatMap(check, set))));

        if (required && session && saved) {
          // A saved license opens the hub at once. The Worker's answer follows and can take it back.
          const restore = Effect.gen(function* () {
            const token = yield* read(session);
            const license = token ? yield* read(saved) : null;
            const until = token && license ? yield* validUntil(license, token) : null;
            if (until) yield* set(licensed(until));
          });
          const renew = Effect.gen(function* () {
            const { status, until } = yield* refresh;
            const left = until - (yield* Clock.currentTimeMillis);
            yield* Effect.sleep(
              Duration.millis(
                status.state === "offline" ? minute : Math.max(Math.min(left, day), 1000),
              ),
            );
          });
          yield* Deferred.await(wanted).pipe(
            Effect.andThen(restore),
            Effect.andThen(Effect.forever(renew)),
            Effect.forkScoped,
          );
        }

        return License.of({
          watch: SubscriptionRef.changes(current).pipe(
            Stream.filter((value) => value !== null),
            Stream.map((value) => value.status),
            Stream.changes,
            Stream.onStart(want),
          ),
          refresh: Effect.map(refresh, (value) => value.status),
          allowed: Effect.gen(function* () {
            yield* want;
            yield* Deferred.await(ready);
            const value = yield* SubscriptionRef.get(current);
            if (value?.status.state === "notRequired") return true;
            return (
              value?.status.state === "licensed" && value.until > (yield* Clock.currentTimeMillis)
            );
          }),
          openPage: Effect.gen(function* () {
            const value = yield* SubscriptionRef.get(current);
            return value?.status.state === "unlicensed"
              ? yield* open(value.status.purchaseUrl)
              : false;
          }),
        });
      }),
    );

  /** Refuses every product call while the hub holds no license. */
  static readonly gate = Layer.effect(
    Licensed,
    Effect.gen(function* () {
      const { allowed } = yield* License;
      return Licensed.of((call) =>
        Effect.flatMap(allowed, (ok) => (ok ? call : Effect.fail(new LicenseRequired()))),
      );
    }),
  );
}
