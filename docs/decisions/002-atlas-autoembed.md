# ADR-002 — Use Atlas Automated Embedding for movie plots

**Status** Accepted and implemented

## Context and requirement

Title search and recommendations need a shared semantic representation of the catalogue. Newly inserted or edited movie plots should participate in retrieval without a separate app-managed embedding job.

## Alternatives considered

- **Stored vectors and a trigger.** The earlier design used a trigger to write `fullplot_embedding` and submitted a stored vector with `queryVector`. It gives the application direct control over vectors and embedding lifecycle, at the cost of a trigger, stored fields, credentials, and backfill management. [Historical trigger](../../Atlas/plotChangeTrigger.js)
- **Explicit query embeddings in Express.** This gives the application control over model calls and lets it reuse query vectors independently. It adds an external call and requires compatible document embeddings.
- **Atlas AutoEmbed.** Declare the source field and model in the vector index and submit text in search requests.

## Decision and implementation

Use `movie-recommendation` on `movies.fullplot` with `autoEmbed` and `voyage-4-lite`. Atlas handles indexed and query-text embeddings. Express sends `query.text`. Filters use the explicitly indexed `_id` and `type` fields. The older trigger remains useful as a historical example. [Index script](../../Atlas/vectorIndex.js) · [Filter decision](001-vector-search-filtering.md)

Explicit reranking stays a separate operation. Express calls Voyage through the Atlas Model API via the shared client. The multi-seed homepage row relies on rank fusion alone. [Voyage client](../../src/helpers/voyageai.js) · [Multi-seed decision](004-multi-seed-personalization.md)

## Rationale and trade-offs

A text query keeps model and index configuration together and lets all current feature routes query the same catalogue. It also means the configured index and model must be available in the target deployment. Treat score thresholds and stored rankings as model-dependent. The single-favourite endpoint tags its cache with the embedding model and refreshes older untagged rankings on demand.

## Validation and limitations

The saved index probes confirmed that the live index was ready and that queries using BSON IDs worked after the filter field was configured. The AutoEmbed migration smoke test for *After Earth* found scores of roughly 0.756–0.783 across the ten retrieved candidates. The previous 0.8 cutoff excluded all ten, so the configurable baseline cutoff was set to 0.75. That choice comes from one fixture. A broader relevance study would be needed to calibrate it. The benchmark records vector-call latency with embedding included and has no separate embedding token counts. [Index probes](../../evaluation/pre-filter-benchmark/preflight.json) · [Saved methodology](../../evaluation/post-filter-baseline/README.md) · [Baseline configuration](../../src/config.js)
