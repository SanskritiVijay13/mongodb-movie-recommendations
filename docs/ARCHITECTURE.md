# Architecture (current)

Grounded in the repository as it exists today. Planned work is in [`ROADMAP.md`](ROADMAP.md).

## Stack

| Layer | Tech | Location |
|-------|------|----------|
| API | Express (ESM) | `src/` |
| UI | React 18 + Vite | `frontend/` |
| Data | MongoDB Atlas (`sample_mflix`) | via `src/helpers/db.js` |
| Embeddings / rerank | Voyage AI (Atlas Model API for Node; public Voyage API in Atlas trigger) | `src/helpers/voyageai.js`, `Atlas/plotChangeTrigger.js` |
| Tracing | LangSmith (`traceable`) on hybrid search + shared rerank | `searchMovies.js`, `voyageReranker.js` |

## Runtime topology

```
Browser (Vite :5173)
  └─ /api/* proxy → Express (:3000)   [frontend/vite.config.js]
                       ├─ MongoDB Atlas (movies, customers, viewings)
                       └─ Voyage AI (rerank; AutoEmbed via Atlas where used)
```

Atlas database trigger maintains `movies.fullplot_embedding` when `fullplot` changes (`Atlas/plotChangeTrigger.js`). Vector index: `movie-recommendation` (`Atlas/vectorIndex.js`). Plot search also expects Atlas Search index `autocomplete_title` (used in code; not defined in `Atlas/vectorIndex.js`).

## API surface

| Method | Path | Module | Used by UI |
|--------|------|--------|------------|
| `GET` | `/movie` | `getMovie.js` | No |
| `POST` | `/viewing` | `postViewing.js` | Yes |
| `GET` | `/recommendation` | `getRecommendation.js` | Yes |
| `POST` | `/find-by-plot` | `searchMovies.js` | Yes |
| `POST` | `/because-you-watched` | `becauseYouWatched.js` | Yes |

Auth: query param `secret` must match `SECRET` / `config.secret`.

## Implemented retrieval paths

### 1. Hybrid plot search — `POST /find-by-plot`

1. Title branch: `$search` on `autocomplete_title` (autocomplete + boosted text).
2. Plot branch: `$vectorSearch` with AutoEmbed on path `fullplot` (`query: { text }`).
3. `$rankFusion` over both pipelines → top 10.
4. Shared Voyage `rerank-2` (`src/services/voyageReranker.js`).
5. Response: `topMatch`, `allMatches` (with fusion/rerank metadata), `query`.

### 2. Customer recommendation — `GET /recommendation`

1. From customer `viewedMovies`, pick favourite (rating + 0.5 if completed).
2. Optional cache: movie `mostSimilar` if fresh (`cacheSimilarMovies`, `recommendationTimeoutDays`).
3. Else `$vectorSearch` on `fullplot` with the favourite’s plot as `query.text`; filter + `recommendationThreshold`. Cached rankings must match the AutoEmbed model.
4. Voyage `rerank-2` on plots; may write `mostSimilar` back onto the favourite movie.
5. Response: `{ favourite, recommendation }` (single title). Exclude already-viewed when selecting from cache/rerank list.

### 3. Because-you-watched — `POST /because-you-watched`

The Recommendations tab sends a `customerId`. The endpoint uses the newest watched movie with a plot unless the request supplies a `movieId`. Atlas excludes the seed and watched IDs before retrieval. The endpoint then checks eligibility and duplicates, reranks with Voyage, and returns up to 10 titles. Metadata overlaps are returned for diagnostics.

## Data model (app-facing)

- **`movies`**: plot, `fullplot`, optional `fullplot_embedding`, optional `mostSimilar { ids, lastUpdated }`.
- **`customers`**: `_id` is a string (e.g. `customer1`); embedded `viewedMovies` (capped at 50 via `$push` `$slice`).
- **`viewings`**: also written by `POST /viewing`; recommendation path reads the embedded customer array, not this collection.

## Frontend

Tabs in `App.jsx`: Search by Plot, Get Recommendation; modal `ViewingRecorder`. Customer ID is a header input (default `customer1`). Calls go through `/api/...` so local CORS to `:5173` is avoided.

## Offline evaluation

`evaluation/` scripts call the running API and score labeled queries (`evaluate.js`, `collectCandidates.js`, `evaluateTargets.js`, `metrics.js`). Separate from LangSmith traces.
