---
name: verify
description: Pick and run the check that proves a Rofoundry change, from `vp run check` up to the smoke runs and headless screenshots. Use before a commit and whenever you need to see a change working in the built app.
---

# Verify a Rofoundry change

Run the cheapest check that proves the change, then name the command and what it printed. The smoke runs take minutes, so run them only for the areas below.

| What changed                                                | Run                                                                                  |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Anything                                                    | `vp run check`. It must pass before a commit                                         |
| Logic covered by unit tests                                 | `vp run test`, or `vp test run <file>` in the package for one file                   |
| The desktop, the server, the contracts or a migration       | `vp run build`, then `vp run smoke`                                                  |
| `apps/server/src/wsl`, or a server feature that edits files | Add `--wsl=Debian` to the smoke you run                                              |
| Accounts, sign-in or device approval                        | `vp run smoke:auth`                                                                  |
| The game template                                           | `bun packages/game-template/verify.mjs` and the template's `game-verification` skill |

- `vp run test` replays the last pass of each package whose files did not change, and says `cache hit`. `vp run --no-cache test` runs everything. A test that depends on something outside the repository, such as a new Git or WSL version, needs `--no-cache`.
- `vp run build` puts the last bundles back when nothing that they read changed, in about 2 s. Run it before every smoke or headless start instead of working out whether you need it. `vp run --no-cache build` builds from scratch, and `vp run installer` always does.
- `vp run smoke` starts on `apps/desktop/scripts/fixtures/smoke.sqlite`, a database left by an older build. The app must migrate it and open its seeded thread.
- A `--wsl` run seeds the Linux database and removes its Linux profile on exit.
- When several agents share a machine, run the affected files in each worktree. Have one agent run the full suite on the combined change. Each worktree has its own cache and worker pool.
- For a timeout under load, rerun the affected files together with fewer workers, for example `vp test run publishing/Publisher.test.ts publishing/Approvals.test.ts --maxWorkers=1` from `apps/server`. Report both outcomes. The server timeout is 20 s.

## Look at the app headless

Use `vp run headless` to look at or try a change. It needs `vp run build`, shows no window, and keeps its profile, log and screenshots in `.headless/`. A visible window (`vp run start`, `vp run dev` or `--headed`) takes over the user's desktop, so open one only when the user asks.

- `vp run headless start --size 760x520` starts it. `vp run headless` with no command lists the rest: `eval`, `wait`, `hover`, `click`, `type`, `press`, `theme`, `shot` and `stop`.
- For more than one step, use `vp run headless run steps.txt`, or pipe the steps to `vp run headless run`. The file holds one command per line, such as `click .button`, `wait document.querySelector(".panel")` or `shot after.png`. Every separate command starts Node again, so 12 steps take about 3 s in a run and 14 s one by one.
- For a project with a thread, run `vp run smoke` once, then start with `--profile <folder>\home`, where `<folder>` holds the `window.png` that the smoke printed. `--profile` refuses the real and dev data folders.
- If `start` exits with code 13, retry once.
- A click on a link opens no browser in a headless or smoke run. The app writes `link <url>` to `.headless/electron.log` instead.
- Run `vp run headless stop` when you are done.

## Screenshots for a pull request

A pull request that changes desktop UI carries screenshots of the built app in the light and dark modes of the Default theme. Take them on a disposable profile with `vp run headless theme light` or `dark`, then `vp run headless shot`. Close Settings before you switch the theme. Never include a Studio screenshot: it shows a real Roblox account.
