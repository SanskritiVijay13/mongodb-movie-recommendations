# Search by plot

Search by plot lets a user describe a movie in free text, see a top match and other matches from vector search, and confirm the result from the UI or the same API the UI calls.

## Sub-features

- `search-open` opens the Search by Plot tab.
- `search-submit` runs a plot query and shows `Top Match`.
- `search-other` lists additional matches when more than one result returns.
- `search-api` returns the same match shape from `find-by-plot`.

## How to get to it (user POV)

- Open the app and stay on or choose the `Search by Plot` tab.
- Enter a plot description in the textarea and choose `Search`.
- Call `POST /find-by-plot` with the same plot text (via `control-movies api find-by-plot`).

## Driving it with control-movies

Preconditions:

- `control-movies doctor` reports healthy verification-owned frontend and backend.
- Atlas vector search returns matches for the Star Wars–style sample plot used below.

- **Open search tab.** Choose `Search by Plot`. Run `control-movies browser goto` then `control-movies browser click --text "Search by Plot"`. The heading `Search Movies by Plot` is visible.
- **Enter plot.** Type the sample plot. Run `control-movies browser fill --placeholder "Describe the movie plot you're looking for..." --value "A young farm boy discovers he has special powers and joins a rebellion to fight an evil empire in space."`. The `Search` button is enabled.
- **Submit search.** Choose `Search`. Run `control-movies browser click --text "Search" --exact`. Wait until results appear. Run `control-movies browser wait --text "Top Match"`. A movie title heading appears under `Top Match`.
- **API entry.** Run the same query over HTTP. Run `control-movies api find-by-plot --plot "A young farm boy discovers he has special powers and joins a rebellion to fight an evil empire in space." --out artifacts/search-by-plot/api.json`. The JSON contains `topMatch.title` and `allMatches` with length ≥ 1.
- **Proof.** Capture UI state. Run `control-movies browser snapshot --path artifacts/search-by-plot/results.snapshot.txt` and `control-movies browser screenshot --path artifacts/search-by-plot/results.png`. Artifacts show `Movie Recommendations`, `Top Match`, and the matched title. Keep `artifacts/search-by-plot/api.json` as the API side of the proof.

## Gotchas

- Launch probes usable search; if doctor passes but search hangs, Voyage rate limits or the vector index may be cold — wait and retry once, then fail with the response body.
- The `Search` button stays disabled while the textarea is empty; do not assert results before submit.
- Search can take several seconds; wait for `Top Match` or an `Error:` banner, not a fixed short sleep.
- Matching titles vary with the model and index; assert presence of `Top Match` and a non-empty title, not a fixed film name.
- Frontend calls `/api/find-by-plot`; Vite rewrites to backend `/find-by-plot`. Driving only the backend still proves the service but not the UI path — record which entry point you used.
