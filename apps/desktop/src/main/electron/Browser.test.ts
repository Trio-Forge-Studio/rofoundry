import { assert, it } from "@effect/vitest";
import { Diagnostics } from "@rofoundry/contracts/diagnostics";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import { vi } from "vitest";

import { browse, isOwnDownload } from "./Browser.ts";

const quiet = (write: (...args: ReadonlyArray<unknown>) => void) =>
  Effect.map(Console.Console, (console) => new Proxy(console, { get: () => write }));

it.effect("starts the browser on a web page and on nothing else", () =>
  Effect.gen(function* () {
    const open = vi.fn(() => Promise.resolve());
    yield* browse("HTTPS://Example.com/docs", open);
    yield* browse("file:///C:/Windows/System32/calc.exe", open);
    yield* browse("https://accounts.roblox.com@evil.example/login", open);
    assert.deepStrictEqual(open.mock.calls, [["https://example.com/docs"]]);
    assert.deepStrictEqual((yield* Diagnostics.use((service) => service.snapshot)).logs, []);
  }).pipe(Effect.provide(Diagnostics.layer)),
);

it.effect("logs a browser that did not start and carries on", () =>
  Effect.gen(function* () {
    yield* browse("https://example.com/", () => Promise.reject(new Error("no browser")));
    const { logs } = yield* Diagnostics.use((service) => service.snapshot);
    assert.deepStrictEqual(
      logs.map(({ event, level }) => ({ event, level })),
      [{ event: "link.failed", level: "Warn" }],
    );
  }).pipe(Effect.provide(Diagnostics.layer)),
);

it.effect("names the page when it has no browser to start", () =>
  Effect.gen(function* () {
    const write = vi.fn();
    const console = yield* quiet(write);
    yield* browse("https://example.com/a b", undefined).pipe(
      Effect.andThen(browse("ms-settings:privacy", undefined)),
      Effect.provideService(Console.Console, console),
    );
    assert.deepStrictEqual(write.mock.calls, [["link https://example.com/a%20b"]]);
  }),
);

it("keeps only the files the hub's own page made", () => {
  const built = "file:///C:/Program%20Files/Rofoundry/resources/app/dist/index.html";
  const dev = "http://localhost:5173/";
  const id = "0c1e7a52-5b0f-4c58-9d0a-3f3f1f2f6a11";
  assert.isTrue(isOwnDownload("blob:file:///" + id, built));
  assert.isTrue(isOwnDownload("blob:http://localhost:5173/" + id, dev));
  for (const url of [
    "blob:https://example.com/" + id,
    "blob:http://localhost:5173/" + id,
    "blob:null/" + id,
    "https://example.com/setup.exe",
    "data:text/plain,hello",
    "file:///C:/Windows/win.ini",
  ])
    assert.isFalse(isOwnDownload(url, built), url);
  assert.isFalse(isOwnDownload("blob:file:///" + id, dev));
  assert.isFalse(isOwnDownload("blob:http://localhost:5173.example.com/" + id, dev));
});
