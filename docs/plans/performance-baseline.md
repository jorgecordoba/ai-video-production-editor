# Baselines before the Web Studio migration (#93)

Taken on 2026-12-27 on `f6a1d18`, the last commit before the migration work.

## Upstream

- The fork stopped following `upstream/main` on 2026-12-27. The last commit taken from it is `9fb4244`, merged in `46644b6` and tagged `upstream-last-sync`.
- History, the GPL-3.0-or-later licence, `NOTICE` and the credit to the original project stay.
- A model or fix wanted from upstream later is ported by hand, in its own issue.

## Tests and size

| What | Value |
|---|---|
| `npm test` (Linux, Node 22) | 2371 tests: 2367 pass, 0 fail, 4 skipped |
| `npx tsc -p tsconfig.build.json --noEmit` | no errors |
| Source in `src/` and `electron/`, without tests | 283,544 lines |
| `src/App.tsx` | 10,562 lines |
| `src/workspaces/ProjectHubWorkspace.tsx` | 24,691 lines |
| JavaScript of the web build | 11.6 MB |

A test removed later needs its reason in the journal: the feature is gone, or another test replaces it.

## Speed

`npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" npm run test:perf` opens a made-up project of 60 scenes and 300 shots
(`tests/fixtures/make-projects.mjs large`) in the built desktop app, three times, without network and with autosave off.
Milliseconds, on 4 cores of a Ryzen 7 5800X, without a graphics card:

| What | Median | 95 % | Budget (95 %) |
|---|---:|---:|---:|
| Open the project | 123 | 126 | 200 |
| Script → Storyboard | 294 | 303 | 150 |
| Storyboard → Filming | 111 | 120 | 100 |
| Filming → Concept | 49 | 52 | 60 |
| Concept → Script | 17 | 17 | 60 |
| A key in Script, logline | 11 | 14 | 16 |
| A key in Script, the script itself | 18 | 23 | 16 |
| A key in Filming, video prompt | 38 | 45 | 16 |

React components that run again for one key (always the same number):

| Field | Components | Budget |
|---|---:|---:|
| Script, logline | 132 | 30 |
| Script, the script itself | 216 | 30 |
| Filming, video prompt | 1,089 | 30 |

- **What is counted:** from the click or the key to the first frame painted with the new content. 16 ms is one frame of a 60 Hz screen: above it, typing lags behind the fingers.
- **Budgets** are in `tests/e2e/perf.mjs`; `npm run test:perf -- --check` fails above them. They are checked at the end of Epic 4 (#112, #114) and before Electron is removed (#123), on this same computer: another one gives other numbers. With three runs, the 95 % of a phase is its slowest run, so a single value a little above is not a regression.
- The images of the project are tiny, so decoding large pictures is not part of these numbers.

### After #112 (2026-12-28)

`App.tsx` and `ProjectHubWorkspace.tsx` read stores. The numbers of components below are always the same; the times are medians of runs made one after the other on this computer, before (#111) and after.

| What | Before | After |
|---|---:|---:|
| Components for a key in Script, logline | 92 | 49 |
| Components for a key in Script, the script itself | 155 | 98 |
| Components for a key in Filming, video prompt | 1,048 | 52 |
| A key in Script, logline (ms) | 22.3 | 18 |
| A key in Script, the script itself (ms) | 33.7 | 25.8 |
| A key in Filming, video prompt (ms) | 65.1 | 42 |
| Script → Storyboard (ms) | 607 | 552 |
| Storyboard → Filming (ms) | 227 | 210 |

This computer was slower that day than for the table above, so only the two columns can be compared. The budgets are for #114, which splits the phases and gives the fields their own drafts.
