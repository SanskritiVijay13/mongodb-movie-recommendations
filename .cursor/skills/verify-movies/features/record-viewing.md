# Record a viewing

Record viewing lets a user mark a found movie as watched for the current customer ID, set completion and a like/neutral/dislike rating, and persist that event so recommendations can use it.

## Sub-features

- `viewing-open` opens the recorder from a movie card.
- `viewing-rate` sets liked / neutral / disliked.
- `viewing-save` submits the viewing and closes the modal.
- `viewing-cancel` dismisses without saving.
- `viewing-api` posts the same payload through the viewing API.

## How to get to it (user POV)

- From a search or recommendation movie card, choose `Record Viewing`.
- In the modal, optionally toggle `Watched to the end`, choose a rating, then choose `Record Viewing`.
- Choose `Cancel` or `×` to dismiss without saving.
- Call `POST /viewing` with customer, movie id, rating, and completed (via `control-movies api viewing`).

## Driving it with control-movies

Preconditions:

- `control-movies doctor` is healthy.
- A search result is on screen (complete `search-by-plot` first) or you already know a movie `_id` for the API path.
- Header `Customer ID` is set to the customer under test (default `customer1`).

- **Open recorder.** Choose `Record Viewing` on the top match. Run `control-movies browser click --text "Record Viewing"`. A modal heading `Record Viewing` appears with the movie title.
- **Set rating.** Choose `Liked`. Run `control-movies browser click --text "Liked"`. The liked control is selected.
- **Save viewing.** Submit the form. Run `control-movies browser click --text "Record Viewing" --exact` on the modal submit control (the form’s submit button). The modal closes.
- **API entry.** If proving HTTP only, post a viewing. Run `control-movies api viewing --customer customer1 --movie <movieId> --rating 1 --completed true --out artifacts/record-viewing/api.json`. HTTP success and a non-error body are required.
- **Confirm side effect.** Switch to recommendations for the same customer (see `get-recommendation.md`) or re-open search and note the recorded movie id in `artifacts/record-viewing/`. A bare modal close without a later read is insufficient mutation proof.
- **Proof.** Before submit, capture the open modal. Run `control-movies browser snapshot --path artifacts/record-viewing/modal.snapshot.txt` and `control-movies browser screenshot --path artifacts/record-viewing/modal.png`. After save, capture the page without the modal and keep any API JSON.

## Gotchas

- Multiple `Record Viewing` strings exist (card button and modal submit). Prefer clicking the card button first; after the modal opens, click the submit button in the form actions.
- Clicking the overlay or `Cancel` discards the draft; that is not a successful viewing.
- `customer1` with no prior history still accepts new viewings; recommendations fail until at least one viewing exists.
- Movie ids in the API are MongoDB ObjectId strings from `topMatch._id`; do not invent ids.
- Do not delete proof artifacts when clearing test viewings from the database.
