# Get recommendation

Get recommendation lets a user with viewing history ask for a personalized movie suggestion based on a recent favourite, and see both the favourite title and the recommended title.

## Sub-features

- `rec-open` opens the Get Recommendation tab.
- `rec-fetch` loads a recommendation for the header customer ID.
- `rec-empty` surfaces an error when the customer has no viewed movies.
- `rec-api` returns the same payload from `GET /recommendation`.

## How to get to it (user POV)

- Set `Customer ID` in the header.
- Choose the `Get Recommendation` tab, then choose `Get Recommendation`.
- Call `GET /recommendation?customerId=…` (via `control-movies api recommendation`).

## Driving it with control-movies

Preconditions:

- `control-movies doctor` is healthy.
- The customer under test has at least one viewing (complete `record-viewing` first if needed). If history is missing, the journey fails — do not weaken it.

- **Set customer.** Ensure the header customer matches the history you prepared. Run `control-movies browser goto` then `control-movies browser fill --label "Customer ID:" --value "customer1"`.
- **Open tab.** Choose `Get Recommendation`. Run `control-movies browser click --text "Get Recommendation"`. The heading `Get Personalized Recommendation` is visible.
- **Fetch recommendation.** Choose the action button. Run `control-movies browser click --text "Get Recommendation" --exact` then `control-movies browser wait --text "We Recommend:"`. The page shows `Based on your favorite:` and a recommended title.
- **Empty history path.** For a customer with no viewings, the same fetch shows `Error:` with a no-viewed-movies message. That is a failed happy-path proof; record it under Gotchas, do not mark `rec-fetch` verified.
- **API entry.** Run `control-movies api recommendation --customer customer1 --out artifacts/get-recommendation/api.json`. JSON includes `favourite.title` and `recommendation.title`.
- **Proof.** Run `control-movies browser snapshot --path artifacts/get-recommendation/results.snapshot.txt` and `control-movies browser screenshot --path artifacts/get-recommendation/results.png`. Artifacts show `We Recommend:` and both titles. Keep the API JSON.

## Gotchas

- Without viewing history the API returns HTTP 404 (`No viewed movies for customer …`). Fix history via `record-viewing`; do not treat the error banner as a successful recommendation.
- Recommended titles change with embeddings and thresholds; assert structure (`Based on your favorite`, `We Recommend:`), not a fixed film name.
- The tab label and the button share the text `Get Recommendation`; after opening the tab, click the button inside the main panel (`get-recommendation-btn` path is the second exact match if needed — prefer waiting for `Get Personalized Recommendation` then clicking the button).
- Cached similarity on movie documents can make repeats feel sticky; still prove from the UI path.
