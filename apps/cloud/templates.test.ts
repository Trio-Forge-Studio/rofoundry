import { expect, test } from "vitest";
import { grantLicense, inviteToLicense, resetPassword, verifyEmail } from "./src/templates.ts";

const site = "https://rofoundry.com";
const link = 'https://api.rofoundry.com/api/auth/verify-email?token=a.b&callbackURL=x"y';

test.for([
  ["verify", verifyEmail],
  ["reset", resetPassword],
  ["invite", inviteToLicense],
  ["grant", grantLicense],
] as const)("the %s email links to the action in its text and its HTML", ([, render]) => {
  const { text, html } = render(site, link);
  expect(text.match(/https?:\/\/\S+/)?.[0]).toBe(link);
  expect(html).toContain(
    'href="https://api.rofoundry.com/api/auth/verify-email?token=a.b&#38;callbackURL=x&#34;y"',
  );
  expect(html).not.toContain(link);
  expect(html).toContain('src="https://rofoundry.com/email/logo.png"');
});

test("only the emails to a new account show the first prompt", () => {
  expect(verifyEmail(site, link).html).toContain('src="https://rofoundry.com/email/bridge.jpg"');
  expect(inviteToLicense(site, link).html).toContain("bridge.jpg");
  expect(resetPassword(site, link).html).not.toContain("bridge.jpg");
  expect(grantLicense(site, link).html).not.toContain("bridge.jpg");
});
