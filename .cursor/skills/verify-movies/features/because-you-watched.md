# Because you watched

Because you watched shows a horizontal row of similar titles seeded from the customer’s most recent viewing with a usable plot, excluding movies already in that customer’s history.

## Sub-features

- `byw-open` opens the Get Recommendation tab and shows the Because you watched section.
- `byw-row` loads posters titled `Because you watched {seed}`.
- `byw-empty` surfaces a clear empty-history message when the customer has no viewings.
- `byw-api-customer` returns the same payload from `POST /because-you-watched` with `{ customerId }`.
- `byw-api-movie` keeps title-only mode with `{ movieId }` for backward compatibility.
- `byw-exclude` ensures recommended `_id`s are not already in the customer’s viewed set.

## How to get to it (user POV)

- Set `Customer ID` in the header (customer must have viewing history).
- Choose the `Get Recommendation` tab; the Because you watched row loads automatically.
- Choose `Refresh` on that section to reload after recording a viewing.
- Call `POST /because-you-watched` with `{ "customerId": "…" }` or `{ "movieId": "…" }` (via `control-movies api because-you-watched`).

## Driving it with control-movies

Preconditions:

- `control-movies doctor` is healthy.
- The customer under test has at least one viewing with a plot-backed movie (complete `record-viewing` first if needed).

- **Set customer.** Run `control-movies browser goto` then `control-movies browser fill --label "Customer ID:" --value "customer1"`.
- **Open tab.** Choose `Get Recommendation`. Run `control-movies browser click --text "Get Recommendation"`. Wait for heading text starting with `Because you watched`. Run `control-movies browser wait --text "Because you watched"`.
- **Row loaded.** After load, a seed title appears in the heading (`Because you watched …`) and recommendation cards or an empty-row message are visible. Run `control-movies browser wait --text "Refresh"`.
- **Empty history path.** For a customer with no viewings, the section shows a no-viewed-movies / unlock message instead of posters. Record under Gotchas if proving the happy path failed for lack of history.
- **API customer entry.** Run `control-movies api because-you-watched --customer customer1 --out artifacts/because-you-watched/api-customer.json`. JSON includes `becauseYouWatched.title` and `recommendations` (array). No recommendation `_id` should match that customer’s viewed movie IDs.
- **API movie entry.** Run `control-movies api because-you-watched --movie <oid> --out artifacts/because-you-watched/api-movie.json`. JSON includes `becauseYouWatched` and `recommendations`.
- **Proof.** Run `control-movies browser snapshot --path artifacts/because-you-watched/results.snapshot.txt` and `control-movies browser screenshot --path artifacts/because-you-watched/results.png`. Artifacts show `Because you watched` and `Movie Recommendations`. Keep the API JSON files.

## Gotchas

- Without viewing history the customer-scoped API returns HTTP 404 (`No viewed movies for customer …`). Fix history via `record-viewing`; do not treat the empty message as a successful row of recommendations.
- Seed is the newest viewing with a `fullplot`, not the favourite used by Get Recommendation. Headings can differ between the two sections for the same customer.
- Recommended titles change with embeddings and Voyage rerank; assert structure (`Because you watched`, `Refresh`, cards or empty message), not a fixed film name.
- After `Record Viewing` on a row item, choose `Refresh` before asserting that title left the row.
- The tab label `Get Recommendation` also opens the personalized button section; wait for `Because you watched` specifically when proving this feature.
- The AutoEmbed index must define `_id` as a filter field. Atlas excludes the seed and watched IDs before retrieval, and the endpoint checks those IDs again during eligibility.
