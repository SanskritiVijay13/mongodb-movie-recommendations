# AutoEmbed pre-filter comparison

Atlas reported `movie-recommendation` as `READY` and queryable. The definition includes `_id` as a filter field alongside `fullplot` with `voyage-4-lite`. The BSON ObjectId `$eq` probe returned only the seed and the `$nin` probe returned 50 rows with both specified IDs absent. All five warm-ups and 25 measured runs succeeded. [Live index and filter checks](preflight.json)

From the repository root, with dependencies installed and `MONGODB_URI` and `VOYAGE_API_KEY` in `.env`, replay into a fresh directory.

```sh
node evaluation/benchmarkBecauseYouWatched.js evaluation/post-filter-baseline/config.json evaluation/pre-filter-replay pre-filter
```

The variant adds the seed ID and the fixture's watched IDs to `$vectorSearch.filter._id.$nin`. It retains the same defensive checks after retrieval. At benchmark time, the endpoint default was post-filtering. Both runs use the same seed, exclusion fixtures, and retrieval and reranking limits. Total time includes the seed lookup and pipeline execution. HTTP and customer reads are outside the timing.

## Candidates and usage

Both variants retrieved 50 and returned 10 in every measured run. The arrows show post-filter → pre-filter. Utilisation is the number sent to Voyage out of 30. Starvation counts measured runs with fewer than 30 eligible candidates.

| Scenario | Watched removed after retrieval | Eligible | Voyage utilisation | Starved | Median Voyage tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| movie-only | 0 → 0 | 49 → 50 | 30 → 30 | 0 → 0 | 13,160 → 13,160 |
| light | 0 → 0 | 49 → 50 | 30 → 30 | 0 → 0 | 13,160 → 13,160 |
| moderate | 0 → 0 | 49 → 50 | 30 → 30 | 0 → 0 | 13,160 → 13,160 |
| heavy | 0 → 0 | 49 → 50 | 30 → 30 | 0 → 0 | 13,160 → 13,160 |
| similar-to-seed | 30 → 0 | 19 → 49 | 19 → 30 | 5 → 0 | 8,420 → 13,298 |

The measured experiment attempted 30 AutoEmbed queries and 30 Voyage reranks, plus two AutoEmbed preflight probes. These counts exclude SDK retries. The search responses provide no separate embedding usage.

## Latency

Values are median (minimum–maximum) in milliseconds, post-filter → pre-filter. Warm-ups are excluded.

| Scenario | Atlas vector search | Post-filter processing | Voyage rerank | Total |
| --- | --- | --- | --- | --- |
| movie-only | 372.73 (363.23–384.36) → 377.40 (364.34–396.70) | 0.99 (0.93–1.32) → 1.07 (0.71–2.84) | 379.79 (370.93–444.78) → 390.08 (384.63–692.16) | 771.12 (763.73–844.16) → 793.06 (785.84–1077.86) |
| light | 369.43 (363.24–380.14) → 390.16 (388.13–426.62) | 0.95 (0.79–1.30) → 0.99 (0.40–1.52) | 378.47 (364.39–419.66) → 397.26 (373.51–439.00) | 761.91 (758.32–808.68) → 820.60 (811.75–848.53) |
| moderate | 375.94 (371.46–412.86) → 379.70 (377.95–384.42) | 0.85 (0.78–0.88) → 0.79 (0.51–1.11) | 384.15 (373.19–393.28) → 395.06 (384.17–412.90) | 782.85 (767.98–824.67) → 798.33 (785.87–812.86) |
| heavy | 382.03 (366.27–397.58) → 380.06 (371.10–397.24) | 0.76 (0.62–1.01) → 0.75 (0.46–0.86) | 385.06 (382.41–618.17) → 375.56 (373.39–405.85) | 784.17 (769.19–1033.03) → 794.38 (764.02–805.77) |
| similar-to-seed | 378.51 (368.27–382.29) → 389.24 (373.03–439.99) | 0.38 (0.31–0.75) → 0.68 (0.16–0.85) | 362.11 (352.66–370.78) → 416.46 (371.48–621.57) | 756.66 (749.76–764.11) → 834.27 (810.75–1038.04) |

## Recommendation overlap

Overlap is the number of shared movie IDs in the two top-10 lists, comparing measured iterations by ordinal. New IDs were returned by pre-filtering at least once and were absent from all five corresponding post-filter top-10 lists.

| Scenario | Shared top-10 IDs, median (range) | Newly returned titles (movie ID) |
| --- | ---: | --- |
| movie-only | 9 (9–10) | None |
| light | 10 (9–10) | None |
| moderate | 9 (9–10) | None |
| heavy | 10 (9–10) | None |
| similar-to-seed | 7 (7–7) | Macropolis (`573a13d9f29313caabda9c26`), The Nutcracker in 3D (`573a13bdf29313caabd5a9b9`), Child's Play (`573a1398f29313caabcead74`) |

## Interpretation

- **Candidate supply.** Pre-filtering restored the 30-document shortlist in all five similar-history runs. The other four fixtures already filled the shortlist with post-filtering. Both variants produced ten recommendations in every run. The three newly returned titles show a change in coverage. This experiment has no relevance judgments.
- **Reranker input size.** In the similar-history fixture, Voyage received 11 more documents and reported about 58% more tokens. Its median latency rose by 54 ms, alongside a 78 ms rise in median total latency. A larger input is a plausible contributor. The measurements include network and service time, so they cannot isolate how much of the increase came from input size.
- **Network and service variability.** Across the four scenarios with the same Voyage document and token counts, median total changes ranged from +10 to +59 ms. The movie-only pre-filter Voyage call reached 692 ms in one iteration, while the heavy post-filter call reached 618 ms. Vector latency ranges overlapped in four scenarios. The short, sequential runs and the index update between runs prevent attributing the latency differences solely to the filter. The observed benefit was additional eligible candidates when watched movies occupied a large share of the original retrieval window.

[Exact fixture and parameters](config.json) · [Individual runs, ordered results, and scores](raw.json) · [Pre-filter summary](summary.json) · [Original baseline](../post-filter-baseline/README.md)
