# Technical decisions

Concise record of choices visible in the codebase. Not a full ADR set — add a short entry when a durable choice changes.

## TD-1 — Shared Mongo and Voyage clients

**Decision:** Connect once and reuse (`getDB`, `getVoyageClient`).  
**Why:** Avoid per-request connection overhead.  
**Where:** `src/helpers/db.js`, `src/helpers/voyageai.js`, warmed in `src/index.js`.

## TD-2 — Atlas Automated Embedding

Movie search and both recommendation endpoints use the Atlas AutoEmbed index on `fullplot` with `voyage-4-lite`. They send plot text to Atlas so the application can search without managing stored vectors. The customer recommendation cutoff starts at `0.75`. The old `0.8` cutoff rejected all ten live AutoEmbed candidates for the After Earth smoke-test seed, which scored about `0.756–0.783`. The customer recommendation cache tags new rankings with the embedding model so the endpoint can refresh older entries on demand. [Index definition](../Atlas/vectorIndex.js)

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

## TD-10 — Because-you-watched seed selection and pre-filtering

`POST /because-you-watched` accepts `customerId`, `movieId`, or both. An explicit movie takes precedence. Otherwise, the endpoint uses the newest watched movie with a plot. The default query excludes the seed and watched BSON ObjectIds with `$vectorSearch.filter._id.$nin`. After retrieval, the endpoint still checks IDs, duplicate titles, and missing titles or plots. Deployments need the `_id` filter field on the AutoEmbed index and should wait for the index to become ready before deploying the endpoint. [Index definition](../Atlas/vectorIndex.js)

The fixed Toy Story benchmark used `voyage-4-lite`, 1,000 candidates, a vector limit of 50, a Voyage shortlist of up to 30, and a final limit of 10. Both variants ran one warm-up and five measured iterations per scenario. For history containing the nearest neighbours, pre-filtering raised eligible candidates from 19 to 49, filled all 30 Voyage slots, and eliminated shortlist starvation in all five runs. Both variants returned 10 recommendations, with seven shared IDs. The other four scenarios already filled the Voyage shortlist with post-filtering. [Post-filter baseline](../evaluation/post-filter-baseline/README.md) · [Pre-filter comparison](../evaluation/pre-filter-benchmark/README.md)

In the similar-history scenario, median vector latency rose from 379 to 389 ms, Voyage latency from 362 to 416 ms, and total latency from 757 to 834 ms. Voyage processed 13,298 tokens per run versus 8,420 for the shorter shortlist. The larger input plausibly contributed to the increase. The sequential runs also showed variability with equal input sizes, so service and network effects cannot be isolated. The decision prioritizes keeping the shortlist full when watched titles overlap heavily with retrieval. Both benchmark modes remain available with the same saved fixtures. [Benchmark script](../evaluation/benchmarkBecauseYouWatched.js)

## Open / follow-ups

- `autocomplete_title` index is required by code but not created in `Atlas/vectorIndex.js` / README.
- Some `Atlas/` helpers reference DB name `movie_recommendations`; app config uses `sample_mflix`.
- Runtime requires env overrides for URI, secret, and Voyage key (`src/index.js`). `src/config.js` keeps those fields empty on purpose.
