# Because you watched

This homepage row recommends titles similar to one watched movie. It defaults to the newest stored viewing with a usable plot. API callers can also provide an explicit seed. [Homepage](../../frontend/src/components/HomePage.jsx) · [Endpoint](../../src/endpoints/becauseYouWatched.js)

## Execution flow

1. Read the requested customer history, if supplied, and resolve its viewed IDs. Use the explicit seed when present. Otherwise walk the newest-first embedded history until a movie with a plot is found.
2. Run AutoEmbed vector retrieval using the seed plot. Exclude the seed and watched IDs in Atlas before applying the result limit.
3. In Express, preserve vector rank, recheck excluded IDs, drop missing titles or plots, and deduplicate by title, year, and type. Collect overlap diagnostics for inspection.
4. Send up to 30 eligible candidates to Voyage `rerank-2` with plot and title metadata. Return up to ten in reranked order. Diagnostic overlap fields do not feed a separate ranking formula.

## Aggregation pipeline

```javascript
[
  {
    $vectorSearch: {
      index: config.moviesVectorIndex,
      path: 'fullplot',
      query: { text: watchedMovie.fullplot },
      filter: { _id: { $nin: [...viewedIds, watchedMovie._id] } },
      numCandidates: 1000,
      limit: 50
    }
  },
  { $project: { ...movieProjection, vectorScore: { $meta: 'vectorSearchScore' } } }
]
```

The watch filter uses BSON ObjectIds. A movie-only request excludes its seed. The vector stage does not apply a type filter, so the row can include series. [Vector index](../../Atlas/vectorIndex.js)

## API contract

Send `POST /because-you-watched?secret=…` with JSON containing `customerId`, `movieId`, or both. If both are present, the explicit movie is the seed and that customer needs a viewing history. A successful response includes `becauseYouWatched` and `recommendations`. When results are ranked it also returns `recommendationModel`, with candidate counts, vector settings, reranker, and available usage. Results include vector and rerank scores and positions, rank change, and overlap diagnostics. No eligible candidates yields `200` with the seed and an empty list. Invalid input or a plotless explicit seed yields `400`, bad secret `403`, missing history or seed `404`, and pipeline errors `500`.

## MongoDB capabilities and alternatives

MongoDB supplies the embedded history and resolves seed and candidate documents from one catalogue. Vector pre-filtering lets eligible movies fill the returned window. With post-filtering alone, watched neighbours can take up that window. Defensive application filtering still handles title-level deduplication and usability. Both modes can be reproduced by the benchmark runner. [ADR-001](../decisions/001-vector-search-filtering.md) · [ADR-002](../decisions/002-atlas-autoembed.md) · [Benchmark runner](../../evaluation/benchmarkBecauseYouWatched.js)

## Validation and limitations

In the saved Toy Story fixture with highly similar viewing history, pre-filtering increased eligible candidates from 19 to 49 and restored the 30-item Voyage shortlist in all five measured runs. Both modes still returned ten. The median pipeline time increased from about 757 to 834 ms, alongside a larger rerank input. The ADR records the complete scenario comparison, usage, and limits. These runs did not isolate network effects or judge recommendation relevance. [ADR-001 results](../decisions/001-vector-search-filtering.md#6-results) · [Raw comparison](../../evaluation/pre-filter-benchmark/raw.json)
