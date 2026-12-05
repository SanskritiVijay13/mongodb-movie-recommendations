# Technical decisions

Concise record of choices visible in the codebase. Not a full ADR set — add a short entry when a durable choice changes.

## TD-1 — Shared Mongo and Voyage clients

**Decision:** Connect once and reuse (`getDB`, `getVoyageClient`).  
**Why:** Avoid per-request connection overhead.  
**Where:** `src/helpers/db.js`, `src/helpers/voyageai.js`, warmed in `src/index.js`.

## TD-2 — Two embedding strategies

**Decision:** Keep stored `fullplot_embedding` (Atlas trigger + `voyage-3-large`) for customer recommendations, and AutoEmbed on `fullplot` (comments reference `voyage-4-lite`) for hybrid search / because-you-watched.  
**Why:** Trigger-backed vectors support `queryVector` reuse and `mostSimilar` caching; AutoEmbed simplifies query-time plot search without client-side embed calls.  
**Implication:** Index and model changes for one path do not automatically apply to the other. See `Atlas/plotChangeTrigger.js`, `getRecommendation.js`, `searchMovies.js`.

## TD-3 — Hybrid fusion then Voyage rerank

**Decision:** `$rankFusion` (title autocomplete/text + plot vector) → top N → Voyage `rerank-2`.  
**Why:** Lexical + semantic recall, then cross-encoder-style ordering.  
**Where:** `searchMovies.js`, shared helper `voyageReranker.js`. Customer recommendations skip fusion and rerank vector candidates only.

## TD-4 — Viewing history on the customer document

**Decision:** Embed recent viewings on `customers.viewedMovies` with `$push` `$position: 0` `$slice: 50`; also insert into `viewings`.  
**Why:** Recommendation aggregation reads one customer doc; cap bounds document growth.  
**Implication:** Recs ignore the `viewings` collection today. Customer `_id` is a string.

## TD-5 — Cache similar movies on the movie document

**Decision:** Optional `mostSimilar { ids, lastUpdated }` on the favourite movie when `cacheSimilarMovies` is true.  
**Why:** Cut repeated vector search cost across customers who share the same favourite.  
**Trade-off:** Staleness window (`recommendationTimeoutDays`); when caching, vector pre-filter excludes only the favourite `_id`, then viewed titles are filtered after rerank.  
**Where:** `src/config.js`, `getRecommendation.js`.

## TD-6 — Secret query param for API access

**Decision:** All mutating/sensitive routes require `?secret=` matching env `SECRET`.  
**Why:** Simple demo auth. Not a production identity model.

## TD-7 — Vite `/api` proxy for local UI

**Decision:** Frontend calls `/api/...`; Vite rewrites to Express `:3000`.  
**Why:** CORS in Express allows `http://localhost` + production URL, not `:5173`.  
**Where:** `frontend/vite.config.js`, `src/index.js` CORS options.

## TD-8 — LangSmith on search path only (partial)

**Decision:** Wrap hybrid search and shared rerank with LangSmith `traceable`; `getRecommendation` uses Voyage directly without that wrapper.  
**Why:** Observability for the hybrid + rerank pipeline first.  
**Implication:** Roadmap item 6 should treat tracing coverage as incomplete.

## TD-9 — Atlas Model API for Node Voyage client

**Decision:** `VoyageAIClient` `environment: 'https://ai.mongodb.com/v1'`.  
**Why:** Use MongoDB Atlas Model API keys from the app. The Atlas trigger still calls `api.voyageai.com` with App Services secret `VOYAGE-API-KEY`.

## TD-10 — Because-you-watched customer seed + viewed exclusion

**Decision:** `POST /because-you-watched` accepts `customerId` and/or `movieId`. With `customerId`, seed is the newest `viewedMovies` entry that has `fullplot`; recommendations drop seed + viewed IDs in eligibility.  
**Why:** Reuse the AutoEmbed + Voyage path for a Netflix-style row without a parallel retriever. Newest-with-plot matches the “Because you watched X” label better than favourite scoring.  
**Trade-off:** The AutoEmbed index on `fullplot` rejected `_id` as a `$vectorSearch` filter on the current cluster, so exclusion is post-retrieval (eligibility), not ANN pre-filter.  
**Where:** `src/endpoints/becauseYouWatched.js`, UI `frontend/src/components/BecauseYouWatched.jsx`.

## Open / follow-ups

- `autocomplete_title` index is required by code but not created in `Atlas/vectorIndex.js` / README.
- Some `Atlas/` helpers reference DB name `movie_recommendations`; app config uses `sample_mflix`.
- Runtime requires env overrides for URI, secret, and Voyage key (`src/index.js`). `src/config.js` keeps those fields empty on purpose.
- If Atlas adds `_id` (and optionally `type`) as filter fields on the AutoEmbed vector index, move BYW viewed exclusion into `$vectorSearch.filter` for better recall under large histories.
