# Roadmap

Separate **shipped in this repo** from **planned**. Agents should not treat planned items as existing code.

## Done (current implementation)

| Capability | Where |
|------------|--------|
| Semantic / vector retrieval | Stored embeddings + `$vectorSearch` (`getRecommendation`); AutoEmbed on `fullplot` (search / because-you-watched) |
| Hybrid search + `$rankFusion` | `src/endpoints/searchMovies.js` |
| Voyage reranking (`rerank-2`) | `src/services/voyageReranker.js`; also inline in `getRecommendation.js` |
| Viewing history capture | `POST /viewing` → customer `viewedMovies` (+ `viewings` collection) |
| Basic personalised recommendation | `GET /recommendation` — favourite from history → similar movies → rerank → one result |
| Because-you-watched API | `POST /because-you-watched` (no UI tab) |
| React UI for search / recommend / record | `frontend/` |
| Atlas embed trigger + vector index scripts | `Atlas/` |
| Early eval + observability | `evaluation/` offline metrics; LangSmith traces on hybrid search + shared rerank |

Setup detail: [`README.md`](../README.md). Behaviour detail: [`ARCHITECTURE.md`](ARCHITECTURE.md).

## Planned (remaining)

Ordered product direction for a fuller Netflix-style experience. None of these are implemented as end-to-end product features yet.

1. **Personalised recommendations (beyond today’s single favourite)**  
   Richer ranking than “one favourite → one similar title” (multi-signal preference, rows/rails, stronger use of history). Build on `getRecommendation.js` / viewing model; do not assume a blank slate.

2. **Netflix-style homepage**  
   Multi-row discovery UI (trending, because-you-watched, genres, etc.). Frontend today is two tabs + a viewing modal.

3. **Conversational recommendation agent**  
   Natural-language dialogue that drives search/recommend actions. No chat agent in `src/` or `frontend/` today.

4. **LangGraph integration**  
   Graph-orchestrated agent workflows. Stack today is Express handlers + optional LangSmith tracing only.

5. **Short-term and long-term memory**  
   Session vs durable user memory for the agent. Today: capped `viewedMovies` on the customer doc (and optional `mostSimilar` cache on movies).

6. **Evaluation, observability and guardrails**  
   Expand beyond current offline scripts and LangSmith traces: broader eval harness, production observability, and safety/quality guardrails for agent and ranking paths.

## Guidance for agents

- Document and implement against **Done** unless the task explicitly targets a **Planned** item.
- When starting a planned item, extend existing modules where they already cover part of the problem (especially items 1 and 6).
- Keep new design notes in [`TECHNICAL_DECISIONS.md`](TECHNICAL_DECISIONS.md) when behaviour or stack choices change.
