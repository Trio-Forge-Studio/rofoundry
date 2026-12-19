import { expect, it } from "vitest";

import { localizePath, negotiate, splitLocale } from "./locales.ts";
import { routeLocale } from "./server.ts";

const page = (path: string, headers: Record<string, string> = {}) =>
  routeLocale(
    new Request("https://rofoundry.com" + path, { headers: { accept: "text/html", ...headers } }),
  );

it("picks the first supported language by quality, across regions", () => {
  expect(negotiate("fr-CA,fr;q=0.9,en;q=0.8")).toBe("fr");
  expect(negotiate("de-DE,en;q=0.5,fr;q=0.7")).toBe("fr");
  expect(negotiate("en-GB,fr;q=0.9")).toBe("en");
  expect(negotiate("fr;q=0,en")).toBe("en");
  expect(negotiate("de")).toBe("en");
  expect(negotiate(null)).toBe("en");
});

it("adds and removes the locale prefix", () => {
  expect(localizePath("fr", "/")).toBe("/fr-FR");
  expect(localizePath("fr", "/account")).toBe("/fr-FR/account");
  expect(localizePath("en", "/account")).toBe("/account");
  expect(splitLocale("/fr-FR/account")).toEqual({
    locale: "fr",
    prefix: "fr-FR",
    path: "/account",
  });
  expect(splitLocale("/fr-FR")).toEqual({ locale: "fr", prefix: "fr-FR", path: "/" });
  expect(splitLocale("/account")).toEqual({
    locale: undefined,
    prefix: undefined,
    path: "/account",
  });
});

it("sends a first visit to the browser's language and remembers it", () => {
  const french = page("/terms-of-service?x=1", { "accept-language": "fr-FR,fr;q=0.9" });
  expect(french.redirect).toBe("/fr-FR/terms-of-service?x=1");
  expect(french.cookie).toMatch(/^locale=fr-FR; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
  const english = page("/", { "accept-language": "en-US" });
  expect(english.redirect).toBeUndefined();
  expect(english.cookie).toMatch(/^locale=en-US;/);
});

it("follows the saved language over the browser's", () => {
  expect(page("/", { "accept-language": "fr", cookie: "a=1; locale=en-US" })).toEqual({});
  expect(page("/account", { cookie: "locale=fr-FR" })).toEqual({ redirect: "/fr-FR/account" });
  // A French address renders French whatever the cookie says.
  expect(page("/fr-FR/account", { cookie: "locale=en-US" })).toEqual({});
});

it("treats /en-US as picking English and fixes the prefix's case", () => {
  const english = page("/en-US/account", { cookie: "locale=fr-FR" });
  expect(english.redirect).toBe("/account");
  expect(english.cookie).toMatch(/^locale=en-US;/);
  expect(page("/en-US", { cookie: "locale=fr-FR" }).redirect).toBe("/");
  expect(page("/fr-fr/account", { cookie: "locale=fr-FR" })).toEqual({
    redirect: "/fr-FR/account",
  });
});

it("leaves requests that are not page loads alone", () => {
  const json = new Request("https://rofoundry.com/", {
    headers: { accept: "application/json", "accept-language": "fr" },
  });
  expect(routeLocale(json)).toEqual({});
  const post = new Request("https://rofoundry.com/", {
    method: "POST",
    headers: { accept: "text/html", "accept-language": "fr" },
  });
  expect(routeLocale(post)).toEqual({});
});
