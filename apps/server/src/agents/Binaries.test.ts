import { expect, it, onTestFinished, vi } from "vitest";
import { environment } from "./Binaries.ts";

it("keeps Claude's credentials from Codex in any letter case", () => {
  onTestFinished(() => void vi.unstubAllEnvs());
  vi.stubEnv("anthropic_auth_token", "private");
  vi.stubEnv("Claude_Code_OAuth_Token", "private");
  expect(Object.values(environment("claude"))).toContain("private");
  expect(Object.values(environment("codex"))).not.toContain("private");
});
