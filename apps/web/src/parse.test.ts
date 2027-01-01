import { expect, it } from "vitest";
import { pageNumber } from "./parse.ts";

it("reads a page number from a URL or a link, and leaves out the first page", () => {
  expect(pageNumber("2")).toBe(2);
  expect(pageNumber(3)).toBe(3);
  for (const value of ["1", "0", "-4", "two", "", "1e999", undefined])
    expect(pageNumber(value)).toBeUndefined();
});
