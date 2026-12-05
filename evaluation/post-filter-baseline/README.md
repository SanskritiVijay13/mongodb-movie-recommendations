# Because You Watched post-filter baseline

Run from the repository root with dependencies installed and `MONGODB_URI` and `VOYAGE_API_KEY` configured in `.env`. The benchmark reads Atlas directly, so the web servers can stay off.

```sh
node evaluation/benchmarkBecauseYouWatched.js \
  evaluation/post-filter-baseline/config.json \
  evaluation/post-filter-replay
```

The saved fixture reuses the same seed movie, index name, and exclusion IDs. To choose fresh fixtures instead, pass `-` in place of the fixture path. Use a fresh output directory for each run.

Each run performs one warm-up and five measured iterations per scenario, sequentially. The budget is 30 AutoEmbed query operations and at most 30 Voyage rerank calls before retries. In discovery mode, the movie-only warm-up also supplies the most similar neighbours for the stress case. Customer histories are read into memory. No customer records or indexes are written.

## How to read the measurements

- **Vector** times the Atlas aggregation call, including query embedding, vector retrieval, network round trips, and result materialization. Atlas does not return separate embedding timing or token usage in these query results.
- **Post-filter** includes vector position annotation, eligibility and deduplication, diagnostic metadata, and selection of the Voyage shortlist.
- **Rerank** times the shared Voyage reranker with LangSmith export disabled. It includes the SDK call and result mapping. Voyage token usage is recorded when returned.
- **Total** spans the seed lookup through response-object construction. The benchmark supplies the fixed exclusion IDs directly, so HTTP and customer lookups are outside this timing.
- **Exclusions** attribute the seed to other exclusions even when its ID appears in history. Other exclusions also include duplicate titles and candidates missing a title or plot.
- **Starvation** means fewer than 30 eligible candidates or fewer than 10 returned recommendations. Per-run scores and ordered movie IDs support comparisons of retrieval and ranking. This fixture has no human relevance labels.

[Configuration](config.json) contains the seed and exact exclusion IDs. [Raw results](raw.json) include each warm-up and measured iteration. [Summary](summary.json) reports the median, minimum, and maximum for successful measured runs, excluding warm-ups. A stage that did not complete has a null measurement. The [interrupted attempt](interrupted/raw.json) retains failed runs from before the LangSmith usage metadata fix.

## Observed results

Seed movie was *Toy Story* (1995). All five warm-ups and 25 measured runs completed. The light fixture used two IDs from an existing customer history. Moderate and heavy used deterministic samples from the first 2,000 plotted movies by ID. The stress fixture excluded the 30 closest non-seed IDs from the discovery warm-up.

Latencies are in milliseconds, shown as median (minimum–maximum). Counts were constant across the five measured iterations in each scenario.

| Scenario | Exclusion set | Retrieved / watched excluded / other excluded | Eligible / sent / returned | Vector | Post-filter | Voyage | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| movie-only | 0 | 50 / 0 / 1 | 49 / 30 / 10 | 372.73 (363.23–384.36) | 0.99 (0.93–1.32) | 379.79 (370.93–444.78) | 771.12 (763.73–844.16) |
| light | 2 | 50 / 0 / 1 | 49 / 30 / 10 | 369.43 (363.24–380.14) | 0.95 (0.79–1.30) | 378.47 (364.39–419.66) | 761.91 (758.32–808.68) |
| moderate | 20 | 50 / 0 / 1 | 49 / 30 / 10 | 375.94 (371.46–412.86) | 0.85 (0.78–0.88) | 384.15 (373.19–393.28) | 782.85 (767.98–824.67) |
| heavy | 50 | 50 / 0 / 1 | 49 / 30 / 10 | 382.03 (366.27–397.58) | 0.76 (0.62–1.01) | 385.06 (382.41–618.17) | 784.17 (769.19–1033.03) |
| similar-to-seed | 30 | 50 / 30 / 1 | 19 / 19 / 10 | 378.51 (368.27–382.29) | 0.38 (0.31–0.75) | 362.11 (352.66–370.78) | 756.66 (749.76–764.11) |

- **Latency.** Atlas and Voyage each accounted for roughly half the measured pipeline time. Post-filter processing took at most 1.33 ms. The slowest iteration was a heavy-history run at 1,033 ms total, with 618 ms in the Voyage stage.
- **Candidate starvation.** The similar-history scenario reached Voyage with 19 candidates in all five measured runs. The other scenarios each reached the 30-candidate cap and excluded zero watched candidates from the retrieved set. All scenarios returned 10 results. For this seed and these fixtures, overlap with the retrieved set drove starvation.
- **Ranking and usage.** The movie-only runs all put *Toy Story 2* first. The similar-history runs all put *Jingle All the Way* first after excluding the closest titles. Voyage reported 13,160 tokens per request in the four full-shortlist scenarios and 8,420 in the similar-history scenario.
- **Run accounting.** The completed baseline recorded 30 AutoEmbed query attempts and 30 Voyage rerank calls. The interrupted run recorded 17 attempts at each stage. One additional small Voyage call isolated the tracing error. These counts exclude SDK retries.
