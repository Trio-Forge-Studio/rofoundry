import { expect, it } from "vitest";

import { webAddress } from "./links.ts";

it.each([
  ["https://example.com/a?b=1#c", "https://example.com/a?b=1#c"],
  [
    "http://127.0.0.1:8787/device?user_code=ABCD1234",
    "http://127.0.0.1:8787/device?user_code=ABCD1234",
  ],
  ["HTTPS://Example.com", "https://example.com/"],
  ["https://example.com/a b", "https://example.com/a%20b"],
  // A Cyrillic "а": the browser gets the encoded host, so that is what the hub shows.
  ["https://аpple.com/", "https://xn--pple-43d.com/"],
])("opens the web page %s", (address, expected) => {
  expect(webAddress(address)).toBe(expected);
});

it.each([
  "file:///C:/Windows/System32/calc.exe",
  "C:\\Windows\\System32\\calc.exe",
  "\\\\server\\share\\run.exe",
  "javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "ms-settings:privacy",
  "vscode://file/C:/project",
  "mailto:someone@example.com",
  "about:blank",
  "blob:https://example.com/0c1e",
  "//example.com/a",
  "/docs",
  "example.com",
  "https://",
  "https://example.com:99999",
  "https://accounts.roblox.com@evil.example/login",
  "https://user:secret@example.com/",
  "https://:secret@example.com/",
  " ",
  "",
  undefined,
  null,
  { href: "https://example.com/" },
  ["https://example.com/"],
])("refuses %j", (address) => {
  expect(webAddress(address)).toBeUndefined();
});
