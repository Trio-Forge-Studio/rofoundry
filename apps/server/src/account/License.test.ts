import { expect, it } from "@effect/vitest";
import { AccountError, type LicenseStatus } from "@rofoundry/contracts";
import { hubProduct, licensePath, sessionDigest, signLicense } from "@rofoundry/contracts/cloud";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { vi } from "vitest";
import type { SessionStore } from "./Account.ts";
import { License, type LicenseOptions } from "./License.ts";

const origin = "https://api.example.test";
const purchaseUrl = "https://example.test/account";
const week = 7 * 24 * 60 * 60 * 1000;

function memory(initial: string | null = null) {
  const state = { token: initial, reads: 0, broken: false };
  const store: SessionStore = {
    read: Effect.suspend(() => {
      state.reads++;
      return state.broken
        ? Effect.fail(new AccountError({ reason: "storage" }))
        : Effect.succeed(state.token);
    }),
    write: (token) => Effect.sync(() => void (state.token = token)),
    remove: Effect.sync(() => void (state.token = null)),
  };
  return { state, store };
}

const keyPair = Effect.promise(async () => {
  const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
  const base64 = async (format: "pkcs8" | "raw", key: CryptoKey) =>
    Buffer.from(await crypto.subtle.exportKey(format, key)).toString("base64");
  return {
    signingKey: await base64("pkcs8", pair.privateKey),
    publicKey: await base64("raw", pair.publicKey),
  };
});

/** A Worker with one signed-in desktop, `good`, and a hub wired to it. */
const setup = Effect.fnUntraced(function* (session: string | null = "good") {
  const keys = yield* keyPair;
  const clock = yield* Clock.Clock;
  const sign = (
    bearer: string,
    signingKey = keys.signingKey,
    products: readonly string[] = [hubProduct],
  ) =>
    sessionDigest(bearer).then((sid) => {
      const now = clock.currentTimeMillisUnsafe();
      const claims = { sub: "u1", sid, products, iat: now / 1000, exp: (now + week) / 1000 };
      return signLicense(claims, signingKey);
    });
  const worker = {
    reply: "issue" as "issue" | "refuse" | "expel" | "closed" | "down" | "silent" | "forged",
    calls: 0,
  };
  const forger = yield* keyPair;
  const request: typeof fetch = async (input, init) => {
    worker.calls++;
    expect(input).toBe(origin + licensePath);
    expect(init?.method).toBe("POST");
    const bearer = new Headers(init?.headers).get("authorization")?.slice(7) ?? "";
    const { reply } = worker;
    if (reply === "silent") return new Promise(() => {});
    if (reply === "down") throw new TypeError("fetch failed");
    if (reply === "closed")
      return Response.json({ message: "Licenses are not open yet." }, { status: 503 });
    if (reply === "expel")
      return Response.json({ message: "Sign in to continue." }, { status: 401 });
    if (reply === "refuse") return Response.json({ purchaseUrl }, { status: 403 });
    const key = reply === "forged" ? forger.signingKey : keys.signingKey;
    return Response.json({ token: await sign(bearer, key) });
  };
  const opened: string[] = [];
  const stores = { session: memory(session), saved: memory() };
  const options: LicenseOptions = {
    origin,
    publicKey: keys.publicKey,
    session: stores.session.store,
    saved: stores.saved.store,
    request,
    open: (url) => Effect.sync(() => opened.push(url) > 0),
  };
  return {
    worker,
    opened,
    options,
    forger,
    sign: (...args: Parameters<typeof sign>) => Effect.promise(() => sign(...args)),
    ...stores,
  };
});

const hub = <A, E>(
  options: LicenseOptions,
  body: (license: License["Service"]) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    return yield* body(yield* License);
  }).pipe(Effect.provide(License.layer(options)));

const shown = (license: License["Service"]): Effect.Effect<LicenseStatus | undefined> =>
  license.watch.pipe(Stream.runHead, Effect.map(Option.getOrUndefined));

it.effect(
  "asks for no license unless the build names a Worker and its key, and never in a smoke run",
  () =>
    Effect.gen(function* () {
      const { options, worker } = yield* setup();
      const open = Effect.fnUntraced(function* (changed: Partial<LicenseOptions>) {
        yield* hub({ ...options, ...changed }, (license) =>
          Effect.gen(function* () {
            expect(yield* license.refresh).toEqual({ state: "notRequired" });
            expect(yield* shown(license)).toEqual({ state: "notRequired" });
            expect(yield* license.allowed).toBe(true);
            expect(yield* license.openPage).toBe(false);
          }),
        );
      });
      yield* open({ origin: null });
      yield* open({ publicKey: null });
      vi.stubEnv("ROFOUNDRY_SMOKE_DIR", "smoke");
      yield* open({}).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllEnvs())));
      expect(worker.calls).toBe(0);
    }),
);

it.effect("locks a signed-out hub and drops a license left on the device", () =>
  Effect.gen(function* () {
    const { options, worker, saved, sign } = yield* setup(null);
    saved.state.token = yield* sign("good");
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        expect(yield* license.refresh).toEqual({ state: "signedOut" });
        expect(yield* license.allowed).toBe(false);
      }),
    );
    expect(saved.state.token).toBeNull();
    expect(worker.calls).toBe(0);
  }),
);

it.effect(
  "keeps the license when the stored session cannot be read, and asks again in a minute",
  () =>
    Effect.gen(function* () {
      const { options, session, saved, sign } = yield* setup();
      const token = yield* sign("good");
      saved.state.token = token;
      session.state.broken = true;
      yield* hub(options, (license) =>
        Effect.gen(function* () {
          expect(yield* license.allowed).toBe(false);
          expect(yield* shown(license)).toEqual({ state: "signedOut" });
          expect(saved.state.token).toBe(token);
          session.state.broken = false;
          yield* TestClock.adjust("1 minute");
          yield* license.watch.pipe(
            Stream.takeUntil((status) => status.state === "licensed"),
            Stream.runDrain,
          );
          expect(yield* license.allowed).toBe(true);

          // An open hub stays open for as long as its license holds.
          session.state.broken = true;
          expect(yield* license.refresh).toEqual({ state: "licensed" });
          expect(yield* license.allowed).toBe(true);
          expect(saved.state.token).not.toBeNull();
        }),
      );
    }),
);

it.effect("saves the license the Worker issues and opens the hub", () =>
  Effect.gen(function* () {
    const { options, saved } = yield* setup();
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        expect(yield* license.refresh).toEqual({ state: "licensed" });
        expect(yield* shown(license)).toEqual({ state: "licensed" });
        expect(yield* license.allowed).toBe(true);
      }),
    );
    expect(saved.state.token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  }),
);

it.effect("locks an account that owns no license, at once, and shows where to buy one", () =>
  Effect.gen(function* () {
    const { options, worker, saved, opened } = yield* setup();
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        expect(yield* license.refresh).toEqual({ state: "licensed" });
        expect(yield* license.openPage).toBe(false);
        // A refund reached the Worker: the license saved a moment ago no longer counts.
        worker.reply = "refuse";
        expect(yield* license.refresh).toEqual({ state: "unlicensed", purchaseUrl });
        expect(yield* license.allowed).toBe(false);
        expect(saved.state.token).toBeNull();
        expect(yield* license.openPage).toBe(true);
        expect(opened).toEqual([purchaseUrl]);
      }),
    );
  }),
);

it.effect("signs out when the Worker no longer accepts the session", () =>
  Effect.gen(function* () {
    const { options, worker, session, saved } = yield* setup();
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        expect(yield* license.refresh).toEqual({ state: "licensed" });
        worker.reply = "expel";
        expect(yield* license.refresh).toEqual({ state: "signedOut" });
        expect(yield* license.allowed).toBe(false);
      }),
    );
    expect(session.state.token).toBeNull();
    expect(saved.state.token).toBeNull();
  }),
);

it.effect("runs on the saved license while the Worker gives no answer, until it lapses", () =>
  Effect.gen(function* () {
    for (const reply of ["down", "closed", "forged"] as const) {
      const { options, worker, saved, sign } = yield* setup();
      const token = yield* sign("good");
      saved.state.token = token;
      worker.reply = reply;
      yield* hub(options, (license) =>
        Effect.gen(function* () {
          expect(yield* license.refresh).toEqual({ state: "licensed" });
          expect(yield* license.allowed).toBe(true);
          yield* TestClock.adjust(week - 1000);
          expect(yield* license.allowed).toBe(true);
          yield* TestClock.adjust(1000);
          expect(yield* license.allowed).toBe(false);
          expect(yield* license.refresh).toEqual({ state: "offline" });
          expect(saved.state.token).toBe(token);
          worker.reply = "issue";
          expect(yield* license.refresh).toEqual({ state: "licensed" });
          expect(yield* license.allowed).toBe(true);
          expect(saved.state.token).not.toBe(token);
        }),
      );
    }
  }),
);

it.effect("trusts no saved license from another session, another key or without the hub", () =>
  Effect.gen(function* () {
    const { options, worker, saved, sign, forger } = yield* setup();
    worker.reply = "down";
    for (const token of [
      yield* sign("other"),
      yield* sign("good", forger.signingKey),
      yield* sign("good", undefined, ["wiki"]),
      "not.a.license",
    ]) {
      saved.state.token = token;
      yield* hub(options, (license) =>
        Effect.gen(function* () {
          expect(yield* license.refresh).toEqual({ state: "offline" });
          expect(yield* license.allowed).toBe(false);
        }),
      );
    }
  }),
);

it.effect("opens on the saved license before the Worker answers", () =>
  Effect.gen(function* () {
    const { options, worker, saved, sign } = yield* setup();
    saved.state.token = yield* sign("good");
    worker.reply = "silent";
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        expect(yield* license.allowed).toBe(true);
        expect(yield* shown(license)).toEqual({ state: "licensed" });
      }),
    );
  }),
);

it.effect("asks the desktop and the Worker for nothing until a client is there", () =>
  Effect.gen(function* () {
    const { options, worker, session, saved } = yield* setup();
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        yield* TestClock.adjust("1 day");
        yield* TestClock.withLive(Effect.sleep("20 millis"));
        expect([session.state.reads, saved.state.reads, worker.calls]).toEqual([0, 0, 0]);
        expect(yield* license.allowed).toBe(true);
        expect(worker.calls).toBe(1);
      }),
    );
  }),
);

it.effect("asks again by itself: each day, and each minute while it is locked offline", () =>
  Effect.gen(function* () {
    const { options, worker } = yield* setup();
    // The hub verifies with WebCrypto off the test clock, so step the clock until it has acted.
    const advance = Effect.fnUntraced(function* (step: "1 day" | "1 minute", done: () => boolean) {
      for (let tries = 0; !done(); tries++) {
        expect(tries, "The hub never got there.").toBeLessThan(2000);
        yield* TestClock.adjust(step);
        yield* TestClock.withLive(Effect.sleep("5 millis"));
      }
    });
    yield* hub(options, (license) =>
      Effect.gen(function* () {
        const status = { state: "" };
        yield* license.watch.pipe(
          Stream.runForEach((next) => Effect.sync(() => void (status.state = next.state))),
          Effect.forkScoped,
        );
        yield* advance("1 minute", () => worker.calls === 1 && status.state === "licensed");
        yield* advance("1 day", () => worker.calls === 2);
        worker.reply = "down";
        yield* advance("1 day", () => status.state === "offline");
        const calls = worker.calls;
        yield* advance("1 minute", () => worker.calls > calls);
        worker.reply = "issue";
        yield* advance("1 minute", () => status.state === "licensed");
      }).pipe(Effect.scoped),
    );
  }),
);
