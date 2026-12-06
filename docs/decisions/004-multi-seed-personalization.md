# ADR-004 — Use genre-aware seeds and native weighted fusion for personalized recommendations

**Status** Accepted and implemented for the homepage row

## Context and requirement

The single-favourite baseline represents a profile using one watched title. The homepage should be able to represent several positively rated or completed viewings without introducing an agent, a persisted taste profile, or new infrastructure.

## Alternatives considered

- **Single-favourite retrieval.** One plot provides a simple and inexpensive retrieval input. Its optional movie-level cache can be shared across customers. It cannot represent multiple taste signals in a single result list.
- **Application-side weighted fusion.** Running searches separately gives Express control over ranking functions, parallel requests, and per-seed instrumentation. It also moves ranked lists and merge logic into the application.
- **Native weighted fusion.** Build one branch per seed in an Atlas aggregation. Atlas combines rankings and provides score details.
- **Add Voyage reranking or cache per-profile results now.** Reranking would require defining how to represent several seeds to the model and measuring its value. A profile cache would require keys and invalidation around history, seed weights, and index changes.

## Decision and implementation

Select up to three eligible seeds using preference score and genre coverage. Normalize their weights by the sum of selected scores. Run one filtered AutoEmbed branch per seed and let Atlas combine ranked results with weighted RRF. Keep the row free of an additional rerank stage and cache for V1. Keep the original single-favourite route for comparison. [Seed selection and pipeline](../features/personalized-recommendations.md) · [Implementation](../../src/endpoints/getPersonalizedRecommendations.js)

## Rationale and trade-offs

Preference scores represent explicit ratings and completion. Genre coverage offers a transparent way to choose a different seed when history supports it. A seed's preference weight controls its contribution to fusion and a result can receive contributions from multiple seeds. Native fusion keeps MongoDB responsible for combining ranks and exposing score details.

The heuristic uses catalogue genre labels and recent viewings. An added genre is not a relevance or final-list diversity guarantee. Up to three seeds mean up to three query embeddings within one aggregation request. Deferring caching keeps recommendations responsive to viewing changes and keeps this implementation small, while repeated requests still perform retrieval. Deferring reranking isolates the fusion design for this iteration and avoids another service call. The comparison has not established that either addition would improve the row.

## Validation and limitations

Live checks covered one, two, and three seed branches, normalized weights, genre preference, exclusion and deduplication, and an empty profile. Existing and synthetic histories produced different lists from the baseline. The baseline returns one title and can use a cache, so observed genre counts and elapsed times do not establish a relevance or performance improvement. [Observed comparison](../features/personalized-recommendations.md#validation-and-limitations) · [Comparison runner](../../evaluation/comparePersonalizedVsFavourite.js) · [Weighted RRF rationale](003-hybrid-search-and-reranking.md)

With the API running, compare existing profiles by replacing each example ID with its intended fixture profile. The script reports HTTP status, client latency, distinct genres, overlap by movie ID, and watched-ID violations.

```sh
node evaluation/comparePersonalizedVsFavourite.js single-genre=profile-a mixed=profile-b limited=profile-c empty=unused-profile
```
