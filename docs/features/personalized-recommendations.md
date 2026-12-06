# Personalized recommendations

**We think you'll love these** uses recent viewing history to recommend up to ten unseen movies. The row can combine several plot seeds and displays the chosen titles as its subtitle. Developer Mode exposes the seed scores and weights, client latency, fused scores, and available score details. [Homepage](../../frontend/src/components/HomePage.jsx) · [Movie details](../../frontend/src/components/MovieDetailsModal.jsx)

## Execution flow

```mermaid
flowchart LR
    History["Recent customer viewings"] --> Resolve["Resolve watched films in one catalogue lookup"]
    Resolve --> Seeds["Select and weight up to three seeds"]
    Seeds --> Vector["AutoEmbed branch per seed with watched IDs excluded"]
    Vector --> Fusion["Native weighted rank fusion"]
    Fusion --> Eligible["Recheck eligibility and take up to ten"]
    Eligible --> Home["Home row and Developer Mode"]
```

1. Normalize valid watched IDs and resolve movie documents with one `$in` query. Keep all valid watched IDs as exclusions, even if a viewing is ineligible as a seed.
2. A seed needs a nonblank plot, a finite rating other than −1, and a positive preference score. Score each viewing as `rating + 0.5` when completed, otherwise `rating`.
3. Sort by preference score descending, then viewing time descending. Use original history order for exact ties and keep the strongest eligible viewing per movie.
4. Pick the highest score first. Prefer the highest remaining movie that adds a genre outside the selected genre union. Fill remaining slots with the best eligible movies when no new genre is available. Divide each selected score by the selected scores' sum. One seed receives weight 1.

## Aggregation pipeline

Each named branch (`seed0` through `seed2`, as available) executes `$vectorSearch` on `fullplot` with the seed plot as `query.text`, `filter: { _id: { $nin: viewedIds }, type: 'movie' }`, `numCandidates: 200`, and `limit: 20`. The aggregation combines the branches with `$rankFusion` using `combination.weights` keyed by branch name and `scoreDetails: true`. A final projection emits movie fields, `fusedScore` from `$meta: 'score'`, and `scoreDetails` from `$meta: 'scoreDetails'`. Express preserves fusion order, discards watched and duplicate IDs and unusable results, and caps the row at ten. [Endpoint and seed selector](../../src/endpoints/getPersonalizedRecommendations.js)

## API contract

Send `GET /personalized-recommendations?customerId=…&secret=…`.

| Response field | Meaning |
| --- | --- |
| `seeds[]` | Seed `_id`, title, genres, preference score, and normalized weight. |
| `recommendations[]` | Up to ten movie documents projected for the UI, with `fusedScore` and `scoreDetails`. Score details are opaque ranking diagnostics. |
| `recommendationModel` | Retrieval and embedding labels, null reranker, seed count, vector parameters, ranking stages, and `watchedExcludedCount`. The count is the number of distinct watched IDs passed to the filter, not the number the index would otherwise have returned. |

Missing or blank `customerId` yields `400`. An invalid secret yields `403`. No eligible seeds or no eligible recommendations yields `404` and the home row can show empty-state copy. Processing failures yield `500`.

## MongoDB capabilities and alternatives

Customer and catalogue data stay in Atlas alongside search. Each branch can apply the same indexed BSON exclusion and movie-type filter. Atlas combines ranks in one aggregation and returns ranking diagnostics. Application-side fusion would offer more control over scoring at the cost of retrieving and merging lists in Express. The single-favourite baseline remains available through `GET /recommendation`, with an optional model-tagged cache and Voyage reranking. The multi-seed row defers both caching and reranking. [ADR-002](../decisions/002-atlas-autoembed.md) · [ADR-003](../decisions/003-hybrid-search-and-reranking.md) · [ADR-004](../decisions/004-multi-seed-personalization.md)

## Validation and limitations

The implementation smoke checks exercised one, two, and three live Atlas fusion branches, normalized weights, genre preference, watched-ID exclusion, unique recommendation IDs, and real score details. The homepage showed ten cards and Developer Mode details for the mixed profile. The absent profile showed a friendly empty state.

| Fixture | Results, multi-seed / favourite | Distinct genres | List overlap |
| --- | --- | --- | --- |
| Single-genre | 10 / 1 | 9 / 3 | 0% |
| Mixed | 10 / 1 | 9 / 3 | 0% |
| Limited | 10 / 1 | 8 / 3 | 10% |
| Empty | 404 / 404 | — | — |

These are implementation smoke observations. The mixed and empty cases used a live profile and an absent profile respectively. The single-genre and limited cases used in-memory histories with live Atlas retrieval. There were zero watched-ID violations. The baseline returns one title and can hit a cache, so genre counts and one-off timings are descriptive. The overlap metric divides shared IDs by the union of result IDs. There are no relevance judgments for this comparison. [Fixture arguments and rerun command](../decisions/004-multi-seed-personalization.md#validation-and-limitations) · [Runner source](../../evaluation/comparePersonalizedVsFavourite.js)
