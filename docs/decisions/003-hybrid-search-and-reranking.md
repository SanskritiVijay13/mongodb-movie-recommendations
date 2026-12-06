# ADR-003 — Fuse title and plot rankings in Atlas, then rerank the shortlist

**Status** Accepted and implemented

## Context and requirement

One search box serves title lookups, partial titles, and plot descriptions. A title match can be precise even when its plot vector ranks lower, while a plot description may share few words with the title.

## Alternatives considered

- **Lexical only or vector only.** Each is a useful standalone baseline but relies on a single signal.
- **Application-side fusion.** Separate queries followed by rank merging in Express allow custom fusion or retrieval from different stores. The app must transfer the lists, deduplicate results, and maintain the scoring logic.
- **Native weighted rank fusion.** Combine ranked lists in Atlas. Reranking the resulting shortlist with Voyage is an optional second step.

## Decision and implementation

Use Atlas `$rankFusion` for lexical and semantic retrieval, then send up to ten fused candidates to Voyage `rerank-2`. The weights are 0.4 for title and 0.6 for plot. Preserve the pre-rerank rank and return it alongside the final rank. Express instruments the search and shared reranker with LangSmith. [Search flow and pipeline](../features/semantic-movie-search.md) · [Search handler](../../src/endpoints/searchMovies.js)

Weighted reciprocal rank fusion adds each branch's contribution `weight / (60 + rank)` for a document in that branch. It works with ranked positions and avoids combining lexical and vector scores as if they had the same scale. The application supplies weights and candidate windows. Atlas merges results. [MongoDB rank fusion reference](https://www.mongodb.com/docs/manual/reference/operator/aggregation/rankfusion/)

## Rationale and trade-offs

Native fusion keeps ranking close to the indexed catalogue and avoids an application-owned merge. Voyage can reorder the shortlist against the user's text and candidate context. The external call adds latency, token usage, and an availability dependency. The shortlist is a hard boundary for reranking. A movie outside the ten fused results cannot be recovered in that step.

## Validation and limitations

The repository contains 18 captured queries and 180 candidate rows with pre- and post-rerank positions. The capture shows actual reordering, while its relevance fields are ungraded. Separate graded and target fixtures can compare the two rankings. The saved artifacts do not establish a general lift from the weights or reranking. [Search validation](../features/semantic-movie-search.md#validation-and-limitations) · [Candidate capture](../../evaluation/candidates.json)
