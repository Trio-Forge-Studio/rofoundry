import { expect, it } from "vitest";

import { currencyFor } from "./currency.ts";

it("shows dollars in countries that pay in US dollars and euros everywhere else", () => {
  expect(currencyFor("US", "fr")).toBe("USD");
  expect(currencyFor("PR", "en")).toBe("USD");
  expect(currencyFor("FR", "en")).toBe("EUR");
  expect(currencyFor("DE", "en")).toBe("EUR");
  expect(currencyFor("GB", "en")).toBe("EUR");
  expect(currencyFor("CA", "en")).toBe("EUR");
});

it("follows the page's language when the country is unknown", () => {
  expect(currencyFor(null, "en")).toBe("USD");
  expect(currencyFor(null, "fr")).toBe("EUR");
  expect(currencyFor("XX", "fr")).toBe("EUR");
  expect(currencyFor("T1", "en")).toBe("USD");
});
