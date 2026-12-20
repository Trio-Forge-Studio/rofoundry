---
name: cull-tests
description: Delete tests that protect no behaviour and keep the ones that would fail if the product were rebuilt from scratch. Use when the user says the tests are slop, that agents wrote too many tests, that a test only checks that something exists, or asks for a suite an agent could rebuild Rofoundry against.
---

# Cull tests

Agents pad test suites. Rarely with a test that can never fail. Mostly with copies: ten rows of a table that all go through the same branch, or three tests that break on the same bug. Cull those, and keep every test that is the only one to catch some bug.

A test's title tells you nothing. A test named "shows the suggested model" can be the only guard of the code that picks the model. Judge a test by the code its assertions depend on.

## Do this

1. List the test files you own. Do not scan the whole repository unless asked. To cull all of it, see [Cull the whole repository](#cull-the-whole-repository).
2. Read each test file whole, then the source modules it imports. You cannot judge a test without the code under it.
3. For each test, find the source lines its assertions depend on, and name one concrete edit to them that makes the test fail: flip a condition, change a constant or a threshold, drop a branch, return early. Write it as `file:line: change`.
   - No such edit, because the test passes whatever the code does: delete it.
   - The only edits that break it change copy, a class name or a colour value: delete it.
4. For each edit you named, find the other tests in the package that fail on it. Search the test files for the same function, component or input. A test is a duplicate when every edit that breaks it also breaks another test you keep. Of a group of duplicates, keep the clearest one.
5. For a table of cases (`it.each`, `test.for`), keep one row per branch of the code it reaches and per boundary value. Delete the rows that reach the same branch with a different input.
6. Show a kill list and a keep list before you edit. For each kill, give the test name and the reason: the edit it shares with which kept test, or why no edit breaks it. For each keep, give the edit only it catches. Wait if the user wants to review. Otherwise delete the kill list.
7. Remove what the deletions leave unused: imports, helpers, fixtures, a `describe` with no tests left. Delete a test file that keeps no test.
8. Do not rewrite the kept tests in the same pass. Do not add new tests unless the user asked for replacements.

## Always delete

- **Typecheck tests.** A test that decodes a value with a `Schema` and asserts the fields the schema declares. `vp run check` already fails there.
- **Mock echo tests.** The code under test is replaced by a mock, and the test asserts the mock was called or returned what it was told to.
- **Vendor payload replays.** A test that replays a Stripe, Codex, Claude, ElevenLabs or Roblox payload and asserts only what the fake returned. When it also asserts what we send or how we map the reply, judge it by step 3 like any other test.

## Always keep

- A test that is the only one to catch some edit, whatever its title says.
- A regression test for a bug that happened, when its comment or the git history names the bug.
- A security check: a token kept out of a page, a cache header on a private page, a redirect kept on the site, a limit per address.

## In this repository

- Tests run with Vitest through `vp`. A test gated with `it.runIf(process.platform === "win32")` runs only in the Windows release job, which is no reason to keep or delete it.
- The smoke scripts are journeys, not unit tests: `apps/desktop/scripts/smoke.ts`, `apps/web/smoke.ts` and `apps/web/auth-smoke.ts`. Keep the journey and cull the assertions in it that no edit to our code would break.
- `apps/server/src/speech/Dictionary.cases.test.ts` and `apps/server/src/speech/CleanupScore.test.ts` score real examples. Their cases are known-good literals.
- A fixture such as `apps/desktop/scripts/fixtures/smoke.sqlite` may serve tests you did not touch. Search for it before you delete it.

## Mistakes to avoid

- Deleting a test because its title or its assertion reads like copy, without checking what code the assertion reaches.
- Keeping a test because it "covers" a feature another test already covers.
- Keeping every row of a table because each input looks different.
- Deleting a test you do not understand. Leave it, and list it with the question it raises.

## Cull the whole repository

1. List every `*.test.ts`, `*.test.tsx` and smoke script with its line count, as `git ls-files` gives them.
2. Split them into groups of about 3,000 lines, so that no file is in two groups. Keep the tests of one module together, wherever they live: duplicates hide across files.
3. Start one subagent per group, with this skill, its file list and these rules: edit only its own files, run no checks or tests, and report in the format below.
4. When they finish, run `vp run check`, then `vp run test`. Fix what a deletion broke. A server test that starts git can time out under load, so rerun a failed file alone with `vp test run <file>` in its package before you treat it as a failure.

## When you are done

Report the files touched, the tests deleted with one line each on why, the tests kept, the tests you were unsure about, and one sentence on what an agent could still rebuild from the remaining suite.
