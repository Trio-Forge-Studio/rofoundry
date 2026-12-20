---
name: cull-tests
description: Delete tests that protect no behaviour and keep the ones that would fail if the product were rebuilt from scratch. Use when the user says the tests are slop, that agents wrote too many tests, that a test only checks that something exists, or asks for a suite an agent could rebuild Rofoundry against.
---

# Cull tests

Agents pad test suites. They write tests that confirm a feature exists, that a type already proves, that a button is on the page, or that a mocked API still returns the mock. Those tests pass forever and catch nothing. Cull them, and keep the tests that would still fail if someone rewrote Rofoundry from scratch.

The bar: hand only the surviving tests to an agent and say "rebuild this". Would it ship the real product? Adapted from [Ian Nuttall's skill](https://gist.github.com/iannuttall/dbcbd1bfd394a69de90a4ca1596b5f9c).

## Do this

1. List the test files you own. Do not scan the whole repository unless asked. To cull all of it, see [Cull the whole repository](#cull-the-whole-repository).
2. Read each file whole, then the code it tests where the test alone does not say what it protects.
3. For each test, name in one sentence the behaviour it would catch if that behaviour broke. If you cannot, it is a delete.
4. Show a kill list and a keep list before you edit. Wait if the user wants to review. Otherwise delete the kill list.
5. Remove what the deletions leave unused: imports, helpers, fixtures, a `describe` with no tests left. Delete a test file that keeps no test.
6. Do not rewrite the kept tests in the same pass. Do not add new tests unless the user asked for replacements.

## Delete

- **Existence tests.** "The route exists." "The command is registered." "The component renders." "The catalog has this key." If the only assertion is that something is present, delete it.
- **Typecheck tests.** If `vp run check` already fails when the type is wrong, the test is noise. A test that decodes a value with a `Schema` and asserts the fields the schema declares is one of these.
- **Provider-shape tests.** Tests that replay a mocked Stripe, Codex, Claude, ElevenLabs or Roblox Open Cloud payload and assert the mock. The real API can change tomorrow. Keep a thin contract for _our_ side of an adapter; delete the ones that freeze the vendor's JSON.
- **Mock echo tests.** A test that replaces the code under test with a mock, a stub layer or a fake service, then asserts the mock was called or returned what it was told to.
- **Feature-not-contract tests.** "User can open settings" with no assertion about what settings do. Test the contract: input to output, a permission, an error, the data written.
- **UI chrome.** Snapshots of copy, class names, icon presence, an item being in a menu. Cull heavily. One journey that a real user path works is enough.
- **Duplicates.** Two tests that would fail for the same broken behaviour. Keep the clearer one.

## Keep

- A test that fails if a rebuild drops a user-facing behaviour.
- A test whose expected value comes from a spec, a real example or a known-good literal, not from reading the implementation.
- A test at a public seam: an RPC handler in `apps/server/src/Server.ts`, a Worker route in `apps/cloud`, a CLI or a domain function. Not a private helper.
- A regression test for a bug that happened, when its comment or the git history names the bug.
- A security check: a token kept out of a page, a cache header on a private page, a redirect kept on the site, a limit per address.
- An adapter test only for _our_ interface ("we send an amount and an id"), never for the vendor's current field names.

## In this repository

- Tests run with Vitest through `vp`. A test gated with `it.runIf(process.platform === "win32")` runs only in the Windows release job, which is no reason to keep or delete it.
- The smoke scripts are journeys, not unit tests: `apps/desktop/scripts/smoke.ts`, `apps/web/smoke.ts` and `apps/web/auth-smoke.ts`. Keep the journey and cull the chrome assertions inside it. `apps/desktop/scripts/headless.ts` is a driver, not a test.
- `apps/server/src/speech/Dictionary.cases.test.ts` and `apps/server/src/speech/CleanupScore.test.ts` score real examples. Their cases are known-good literals.
- A fixture such as `apps/desktop/scripts/fixtures/smoke.sqlite` may serve tests you did not touch. Search for it before you delete it.

## Anti-patterns while culling

- Replacing a deleted test with a different existence test.
- Keeping a test because coverage will drop.
- Deleting a test you do not understand. Leave it, and list it with the question it raises.

## Cull the whole repository

1. List every `*.test.ts`, `*.test.tsx` and smoke script with its line count, as `git ls-files` gives them.
2. Split them into groups of related files, about 3,000 lines each, so that no file is in two groups. Keep a feature's tests together, such as the renderer and server halves of speech.
3. Start one subagent per group, with this skill, its file list and these rules: edit only its own files, run no checks or tests, and report in the format below.
4. When they finish, run `vp run check`, then `vp run test`. Fix what a deletion broke. A server test that starts git can time out under load, so rerun a failed file alone with `vp test run <file>` in its package before you treat it as a failure.

## When you are done

Report the files touched, the tests deleted with one line each on why, the tests kept, the tests you were unsure about, and one sentence on what an agent could still rebuild from the remaining suite.
