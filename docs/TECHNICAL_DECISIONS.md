# Technical decisions

The TD identifiers remain stable. Detailed ADRs record alternatives, implementation, evidence, and limits. Start with [Architecture](ARCHITECTURE.md) for the system overview and [Roadmap](ROADMAP.md) for future work.

| ID | Decision | Detail |
| --- | --- | --- |
| TD-1 | Reuse MongoDB and Voyage clients across requests. | [MongoDB client](../src/helpers/db.js) · [Voyage client](../src/helpers/voyageai.js) |
| TD-2 | Use Atlas AutoEmbed on `fullplot` for current search and recommendation paths. | [ADR-002](decisions/002-atlas-autoembed.md) |
| TD-3 | Fuse lexical and vector rankings in Atlas, then rerank the search shortlist with Voyage. | [ADR-003](decisions/003-hybrid-search-and-reranking.md) |
| TD-4 | Write a standalone viewing event and update bounded embedded customer history in one transaction. | [Data model](ARCHITECTURE.md#mongodb-data-model) |
| TD-5 | Cache model-tagged similarity rankings by seed movie for the single-favourite baseline. Apply customer exclusions before returning a recommendation. | [Baseline implementation](../src/endpoints/getRecommendation.js) · [Cache trade-off](decisions/004-multi-seed-personalization.md#alternatives-considered) |
| TD-6 | Use a shared query parameter secret for the demo API. | [API and frontend](ARCHITECTURE.md#api-and-frontend) |
| TD-7 | Route browser API calls through Vite’s development proxy. | [Proxy configuration](../frontend/vite.config.js) |
| TD-8 | Instrument hybrid search and the shared reranker with LangSmith. The single-favourite endpoint calls Voyage directly. | [Model integration](ARCHITECTURE.md#search-indexes-and-model-integration) |
| TD-9 | Use the Atlas Model API for explicit Voyage reranking calls. | [ADR-002](decisions/002-atlas-autoembed.md) |
| TD-10 | Pre-filter seed and watched IDs in Because You Watched and retain defensive eligibility checks. | [ADR-001](decisions/001-vector-search-filtering.md) |
| TD-11 | Select genre-aware seeds and use native weighted RRF for the homepage’s personalized row. Defer caching and reranking for this path. | [ADR-004](decisions/004-multi-seed-personalization.md) |
