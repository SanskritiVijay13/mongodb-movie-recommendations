# Movie Recommendations verification map

This directory is the maintained source for verifying user-facing behavior of the Movie Recommendations app. Read this index before driving, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `control-movies launch` so backend (`http://127.0.0.1:3000`) and frontend (`http://127.0.0.1:5173`) are owned by this run.
- Repo-root `.env` provides `MONGODB_URI`, `SECRET`, and `VOYAGE_API_KEY`. Frontend uses `VITE_SECRET` or defaults to the same documented secret.
- Atlas `sample_mflix.movies` has `fullplot_embedding` values and the `movie-recommendation` vector index.
- Put `.cursor/skills/verify-movies/scripts` on `PATH`.
- Run `control-movies doctor` and require the expected URLs and verification-owned ports.
- Never drive an instance that was not started by this verification run. Ports 3000 and 5173 cannot be shared.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer visible labels, placeholders, and exact button text over CSS selectors or coordinates.
- Treat every command as literal. Keep quoted plot strings and flags unchanged.
- Run browser actions through `control-movies browser`.
- Run direct HTTP checks through `control-movies api`.
- Write proof under `artifacts/<feature-id>/` relative to the skill root.
- Do not remove proof artifacts during cleanup.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes a body/accessibility snapshot and a screenshot with `Movie Recommendations` visible.
- API proof includes the command, response body, and HTTP success.
- Mutation proof includes a second user-facing read (recommendation or re-search) after recording a viewing.
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with control-movies` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Search by plot](./search-by-plot.md) covers plot search from the UI and API, top match display, and proof capture.
- [Record a viewing](./record-viewing.md) covers opening the recorder from a search result, rating, and persisting a viewing.
- [Get recommendation](./get-recommendation.md) covers personalized recommendation after viewing history exists.
- [Because you watched](./because-you-watched.md) covers the Because you watched row on the Recommendations tab and `POST /because-you-watched`.
