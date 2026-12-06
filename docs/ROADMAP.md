# Roadmap

See [Architecture](ARCHITECTURE.md) for the implemented system and [Technical decisions](TECHNICAL_DECISIONS.md) for its design history.

## Completed

| Milestone | Shipped capability |
| --- | --- |
| Semantic and hybrid movie search | Title autocomplete and text search, AutoEmbed plot retrieval, native weighted rank fusion, and Voyage reranking. [Feature](features/semantic-movie-search.md) |
| Viewing history | Record completion and ratings from movie details. MongoDB stores an event and updates the customer's bounded recent history transactionally. [Data model](ARCHITECTURE.md#mongodb-data-model) |
| Because You Watched | Homepage row seeded from recent history. Vector pre-filtering excludes watched IDs before shortlist selection. [Feature](features/because-you-watched.md) · [Benchmark decision](decisions/001-vector-search-filtering.md) |
| Single-favourite and multi-seed recommendations | The original endpoint remains the baseline. The homepage uses the genre-aware, weighted multi-seed row. [Feature](features/personalized-recommendations.md) |
| Demo frontend and validation | Search page, homepage rows, profile selector, movie details, viewing recorder, and Developer Mode. Search evaluation utilities, saved filtering benchmarks, and partial LangSmith tracing are available. [Architecture](ARCHITECTURE.md#validation-sources) |

## Next milestone

Build a custom conversational agent harness from scratch alongside the existing search and recommendation routes. Establish a simple turn loop and a testable conversation entry point. Keep the first milestone independent of durable memory and textual taste profiles.

## Future milestones

1. **Tool calling** — expose existing search and recommendation capabilities through explicit tool schemas and validate their inputs and outputs.
2. **Context engineering** — decide what current conversation state, tool results, and profile context the model receives at each turn.
3. **Short-term memory** — carry recent turns and tool outcomes within a conversation.
4. **Long-term memory** — define which user preferences should persist and how they can be retrieved and updated. Introduce textual taste profiles at this milestone.
5. **LangGraph and checkpoints** — evaluate moving the proven harness into graph orchestration and persisting workflow state for resumable runs.
6. **Agent evaluation** — build conversation fixtures, tool-selection checks, and repeatable checks for grounded recommendations, memory behaviour, and latency.

The existing viewing history is recommendation input. The agent milestones describe capabilities still to be built.
