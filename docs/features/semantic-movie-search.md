# Semantic movie search

The navigation search accepts a title, a partial title, or a plot description. The results page shows a top match and the remaining ranked results. The movie details dialog opens from either result area. [Search page](../../frontend/src/components/SearchPage.jsx)

## Execution flow

```mermaid
flowchart LR
    Query["Title or plot text"] --> API["POST /find-by-plot"]
    API --> Title["Atlas title search · up to 20"]
    API --> Plot["AutoEmbed plot search · up to 20"]
    Title --> Fusion["Weighted rank fusion"]
    Plot --> Fusion
    Fusion --> Shortlist["Top 10"]
    Shortlist --> Rerank["Voyage rerank-2"]
    Rerank --> UI["Top match and ordered results"]
```

## Aggregation pipeline

| Stage | Behaviour |
| --- | --- |
| `$rankFusion.input.pipelines.titleSearch` | `$search` on `autocomplete_title`. The compound `should` branches use `autocomplete` with sequential token order and title `text` with a boost of 3. At least one branch must match. Apply `$limit: 20`. |
| `$rankFusion.input.pipelines.plotSearch` | `$vectorSearch` on `fullplot`, with `query.text` set to the same input, `numCandidates: 100`, and `limit: 20`. |
| `$rankFusion.combination.weights` | Title 0.4 and plot 0.6. |
| `$limit`, then `$project` | Keep ten fused documents. Project movie metadata and the fusion `score`. |

Express assigns `fusionPosition`, builds reranker documents from title, type, genres, year, and plot, and orders the returned items by Voyage rank. [Implementation](../../src/endpoints/searchMovies.js)

## API contract

Send `POST /find-by-plot?secret=…` with JSON `{ "plot": "a farm boy joins a rebellion in space" }`. The handler also accepts `plot` in the query string. A successful response contains `query`, `topMatch`, and `allMatches` with up to ten items, including the top match. Each item can expose fusion score and position, rerank score and position, and rank change. Errors use `400` for missing or blank search text, `403` for an invalid secret, `404` for no matches, and `500` for retrieval or reranking failures.

## MongoDB capabilities and alternatives

Atlas Search and Vector Search retrieve different signals from the same catalogue. AutoEmbed handles the query embedding, and native rank fusion joins the ranked lists inside the aggregation. An application-side design could issue two queries and implement its own merge, useful if the lists came from different systems or needed a custom algorithm. The current design keeps fusion in Atlas and calls Voyage only for the shortlist. [ADR-002](../decisions/002-atlas-autoembed.md) · [ADR-003](../decisions/003-hybrid-search-and-reranking.md)

## Validation and limitations

The saved candidate capture covers 18 queries and 180 rows. For the recorded query “the godfather,” fusion ranked *The Godfather: Part III* first and Voyage moved *The Godfather* to first. This shows a ranking change on one query. All relevance fields in that capture are null. [Candidate capture](../../evaluation/candidates.json)

The small graded evaluator compares hit, recall, reciprocal rank, and nDCG for fusion and Voyage ordering. A separate target-title evaluator matches title, year, and type. The fixture sizes and the ten-candidate shortlist limit what these checks can establish. No aggregate relevance or latency result is committed alongside those scripts. [Graded evaluator](../../evaluation/evaluate.js) · [Graded fixture](../../evaluation/queries.json) · [Target evaluator](../../evaluation/evaluateTargets.js) · [Target fixture](../../evaluation/target_queries.json)
