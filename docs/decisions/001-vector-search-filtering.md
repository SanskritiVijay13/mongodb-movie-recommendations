# ADR-001 — Vector search pre-filtering versus post-filtering

**Status** Accepted and implemented

Applies to the Because You Watched recommendation engine in MongoDB Atlas and Voyage AI.

## 1. Context

The recommendation engine retrieves movies similar to a previously watched movie using MongoDB Vector Search with AutoEmbed (`voyage-4-lite`). Retrieved candidates are subsequently reranked using Voyage AI.

The recommendation pipeline must exclude movies that the customer has already watched.

The original implementation retrieved 50 candidates and excluded watched movies in the application layer before sending up to 30 eligible candidates to the reranker.

## 2. Problem

Post-filtering allows ineligible movies to occupy positions in the vector search result set.

When a customer's viewing history contains movies semantically similar to the seed movie, a significant proportion of retrieved candidates may be removed before reranking.

This leads to candidate starvation, reducing the number of eligible movies available to the reranker.

Increasing `numCandidates` alone does not solve this problem because the retrieval output is still constrained by the vector search limit.

## 3. Root Cause Investigation

An earlier attempt to use `_id` as a vector search pre-filter failed with the following error:

`Path '_id' needs to be indexed as filter`

Controlled experiments established that:

- Unfiltered AutoEmbed retrieval worked.
- Filtering on the indexed `type` field worked.
- Filtering on `_id` using equality, `$ne` and `$nin` failed.
- The failure persisted when valid BSON ObjectIds were supplied.

The live AutoEmbed index did not contain an explicit `_id` filter field.

Although some MongoDB guidance indicated that `_id` was implicitly filterable, this behaviour was not supported by the existing live index.

Adding `_id` as a filter field resolved the issue. Both equality and `$nin` queries subsequently succeeded.

## 4. Approaches Considered

### Approach A: Post-filtering

Vector search → Retrieve 50 candidates → Exclude watched movies → Rerank up to 30 → Return 10

**Advantages:**
- Simple implementation.
- Flexible application-level eligibility rules.
- Does not require additional indexed filter fields.

**Limitations:**
- Ineligible movies consume retrieval positions.
- Can cause candidate starvation.
- Increasing the retrieval limit may introduce unnecessary retrieval overhead.

### Approach B: Pre-filtering

Exclude watched movies within vector search → Retrieve 50 eligible candidates → Defensive eligibility checks → Rerank up to 30 → Return 10

**Advantages:**
- Prevents watched movies from occupying returned candidate positions.
- Improves candidate availability.
- Allows the reranker to consider additional eligible movies.

**Limitations:**
- Requires supported and correctly configured index filter fields.
- Filtered ANN retrieval may have different latency characteristics.
- Larger eligible shortlists can increase reranking token consumption.

## 5. Experimental Methodology

Both approaches were benchmarked against the live Atlas and Voyage services.

The following parameters were held constant:

| Parameter | Value |
|---|---|
| Seed movie | Toy Story |
| Embedding model | voyage-4-lite |
| numCandidates | 1000 |
| Vector search limit | 50 |
| Reranker input limit | 30 |
| Final recommendation count | 10 |
| Test scenarios | 5 |
| Warm-ups per scenario | 1 |
| Measured runs per scenario | 5 |

Exact exclusion IDs were persisted and reused to ensure reproducibility.

## 6. Results

| Scenario | Eligible: Post → Pre | Reranked: Post → Pre | Median latency: Post → Pre |
|---|---|---|---|
| Movie only | 49 → 50 | 30 → 30 | 771 → 793 ms |
| Light history | 49 → 50 | 30 → 30 | 762 → 821 ms |
| Moderate history | 49 → 50 | 30 → 30 | 783 → 798 ms |
| Heavy history | 49 → 50 | 30 → 30 | 784 → 794 ms |
| Similar history | 19 → 49 | 19 → 30 | 757 → 834 ms |

All measured runs returned 10 recommendations under both approaches.

### Key findings

- Pre-filtering eliminated shortlist starvation in all five similar-history runs.
- Eligible candidates increased from 19 to 49, an improvement of approximately 158%.
- Reranker utilisation increased from 63.3% to 100%.
- Similar-history recommendations shared seven of their top ten titles between approaches.
- Local post-filtering work in the original post-filter baseline took at most 1.33 ms across measured runs.
- Similar-history median vector latency rose from 378.51 to 389.24 ms and median rerank latency from 362.11 to 416.46 ms. Median end-to-end latency rose from 756.66 to 834.27 ms.
- Voyage processed approximately 58% more tokens in the similar-history scenario.

## 7. Decision and Implementation

Adopt pre-filtering as the default retrieval strategy while retaining defensive post-filtering.

Use `_id: { $nin: excludeIds }` within `$vectorSearch.filter` to exclude the seed movie and previously watched movies.

Retain application-level eligibility checks for:

- Watched movie exclusion.
- Seed movie exclusion.
- Duplicate candidates.
- Missing plots.

The default is implemented in [the endpoint](../../src/endpoints/becauseYouWatched.js), with the required filter field in [the index definition](../../Atlas/vectorIndex.js). The benchmark retains both modes.

The decision prioritises candidate availability and recommendation coverage over the observed modest increase in end-to-end latency.

## 8. Trade-offs and Limitations

### Candidate availability vs latency

Pre-filtering improves the number of candidates available for reranking but may increase retrieval or reranking costs.

The observed latency increase cannot be attributed solely to pre-filtering because external service and network variability were not controlled through interleaved experiments.

### History size vs semantic overlap

The heavy-history fixture removed no retrieved candidates, whereas the semantically similar history removed 30.

For these fixtures, overlap between viewing history and the retrieved candidate set mattered more than viewing history size.

### Candidate availability vs recommendation relevance

A larger candidate pool gives the reranker more opportunities to identify relevant movies.

However, the experiment does not establish that the newly returned movies are objectively more relevant. This requires labelled relevance judgments or user feedback.

### Generalisability

The benchmark used one seed movie and five fixed scenarios. Results should not be interpreted as universal performance characteristics of filtered vector search.

## 9. Validation and supporting evidence

Atlas reported the index as ready and queryable. BSON ObjectId equality returned just the seed, and the `$nin` probe returned 50 rows with both excluded IDs absent. The pre-filter comparison completed all 25 measured runs. Its timings include network and service work, and neither experiment supplies relevance labels.

- [Benchmark runner](../../evaluation/benchmarkBecauseYouWatched.js)
- [Post-filter baseline and rerun steps](../../evaluation/post-filter-baseline/README.md) · [Fixture](../../evaluation/post-filter-baseline/config.json) · [Raw](../../evaluation/post-filter-baseline/raw.json) · [Summary](../../evaluation/post-filter-baseline/summary.json)
- [Pre-filter comparison](../../evaluation/pre-filter-benchmark/README.md) · [Index probes](../../evaluation/pre-filter-benchmark/preflight.json) · [Raw](../../evaluation/pre-filter-benchmark/raw.json) · [Summary](../../evaluation/pre-filter-benchmark/summary.json)
