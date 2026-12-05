---
name: verify-movies
description: Drive the MongoDB Movie Recommendations web app (React UI + Express API) the way a user does — search by plot, record viewings, get recommendations — and capture proof. Reach for this when proving UI or API behavior for this repo.
---

# Verify Movie Recommendations

Project-local harness for the Movie Recommendations app. Primary surface is the React UI at `http://127.0.0.1:5173` (proxied to Express on `http://127.0.0.1:3000`). Secondary surface is the same HTTP API via `control-movies api`.

Put the helper on `PATH` for the run:

```bash
export PATH="$PWD/.cursor/skills/verify-movies/scripts:$PATH"
```

First-time helper install (once per machine):

```bash
(cd .cursor/skills/verify-movies/scripts && npm install && npx playwright install chromium)
```

## Launch

Requires repo-root `.env` with `MONGODB_URI`, `SECRET`, and `VOYAGE_API_KEY`, plus installed `node_modules` for the root and `frontend/`. Ports **3000** and **5173** must be free — this app does not support side-by-side instances; refuse to drive any process you did not start with this skill.

```bash
control-movies launch
```

Ready means:

1. `GET http://127.0.0.1:3000/` returns `Running on localhost`
2. Frontend responds on `http://127.0.0.1:5173`
3. `POST /find-by-plot` returns a `topMatch.title` (Voyage + Atlas vector index usable)

State lives in `.cursor/skills/verify-movies/.run/state.json`. Logs are scratch; proof artifacts are not.

Teardown:

```bash
control-movies cleanup
```

## Doctor

Run whenever anything looks off:

```bash
control-movies doctor
```

Requires: verification state present, backend/frontend PIDs alive, ports 3000/5173 owned by that run’s process tree, health payload `Running on localhost`, frontend HTTP OK. Never drive an instance whose doctor fails or that was started outside this skill.

## Drive

Read `.cursor/skills/verify-movies/features/README.md`, then the feature file for the journey. Browser actions go through Playwright over a persistent CDP Chromium:

```bash
control-movies browser ensure
control-movies browser goto
control-movies browser click --text "Search by Plot"
control-movies browser fill --placeholder "Describe the movie plot you're looking for..." --value "A young farm boy discovers he has special powers and joins a rebellion to fight an evil empire in space."
control-movies browser click --text "Search" --exact
control-movies browser wait --text "Top Match"
```

API equivalents (same secret as `.env` / `VITE_SECRET`, default documented `secret123`):

```bash
control-movies api find-by-plot --plot "..." --out artifacts/search-by-plot/api.json
control-movies api viewing --customer customer1 --movie <id> --rating 1 --completed true
control-movies api recommendation --customer customer1
```

Stable handles: heading `Movie Recommendations`, tab labels `Search by Plot` / `Get Recommendation`, plot textarea placeholder `Describe the movie plot you're looking for...`, buttons `Search`, `Get Recommendation`, `Record Viewing`, rating labels `Liked` / `Neutral` / `Disliked`, customer field label `Customer ID:`.

## Evidence

Write proof under `.cursor/skills/verify-movies/artifacts/<feature-id>/` (paths passed to `browser` / `api` are relative to the skill root unless absolute).

Proof standards:

- Exercise the real UI path (or the same HTTP routes the UI calls). Do not seed recommendations through internal DB setters.
- Capture the action and the resulting state (screenshot + body/accessibility snapshot, plus API JSON when used).
- Verify side effects for mutations: after `Record Viewing`, a later `Get Recommendation` for that customer must succeed or the viewing API must return success and a follow-up recommendation must reflect history.
- Mocks only at real production boundaries (none in this harness — live Atlas + Voyage).

Example proof capture:

```bash
control-movies browser snapshot --path artifacts/search-by-plot/results.snapshot.txt
control-movies browser screenshot --path artifacts/search-by-plot/results.png
```

## Cleanup

```bash
control-movies cleanup
control-movies browser close   # optional; cleanup already kills the CDP browser
```

Kills only PIDs recorded for this verification run (and their descendants on ports 3000/5173/9222). Does **not** delete `artifacts/`. After cleanup, confirm proof files still exist at the paths you wrote.

## Helpers

| Command | Purpose |
|---|---|
| `control-movies launch` | Start backend + frontend; probe usable search |
| `control-movies doctor` | Read-only health / ownership check |
| `control-movies cleanup` | Tear down run; keep artifacts |
| `control-movies api …` | Health, find-by-plot, viewing, recommendation |
| `control-movies browser …` | CDP Chromium drive, screenshot, snapshot |

Wrapper: `.cursor/skills/verify-movies/scripts/control-movies` → `control-movies.mjs`.
