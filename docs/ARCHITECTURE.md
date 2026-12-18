# Architecture

MFLIX is a React and Express showcase backed by MongoDB Atlas. Atlas holds the catalogue and viewing data, generates search embeddings, and runs lexical search, vector retrieval, and rank fusion. Express chooses seeds, applies feature-specific eligibility, and shapes API responses. Some routes call Voyage for a second ranking pass. [Local setup](../README.md) · [Planned work](ROADMAP.md)

## Runtime topology

```mermaid
flowchart LR
    UI["React homepage, search and movie details"] --> Proxy["Vite /api proxy in local development"]
    Proxy --> API["Express API"]
    API --> DB["MongoDB Atlas data and transactions"]
    API --> Search["Atlas Search, Vector Search and rank fusion"]
    Search --> Embed["Atlas Automated Embedding · voyage-4-lite"]
    Search -. "indexes catalogue fields" .-> DB
    API -->|"selected routes only"| Voyage["Atlas Model API · Voyage rerank-2"]
    API -. "instrumented stages when enabled" .-> Trace["LangSmith"]
```

In development Vite listens on port 5173 and proxies `/api/*` to Express on port 3000. The browser selects a profile ID, which defaults to `customer1`. The homepage loads **Because you watched** and **We think you'll love these** independently. The navbar accepts a title or plot, and movie details open the viewing form. Saving a viewing refreshes the homepage data. Developer Mode displays metadata returned by the API and client request timing. [App entry point](../frontend/src/App.jsx) · [Frontend runbook](../frontend/README.md) · [Proxy configuration](../frontend/vite.config.js)

## MongoDB data model

The app uses the `sample_mflix` database by default. Collection names are configurable. The search index queries the same movie documents used by the API and UI. [Runtime configuration](../src/config.js)

| Collection | Purpose | Document fields used by the app |
| --- | --- | --- |
| `movies` | Catalogue and search source | BSON `_id`, `title`, `fullplot`, `type`, `year`, `genres`, `directors`, `cast`, and poster metadata. The single-favourite baseline can store `mostSimilar { ids, lastUpdated, embeddingModel }`. Older documents can still contain `fullplot_embedding`. |
| `customers` | Per-profile read model for recommendations | String `_id` and embedded `viewedMovies`, newest insertion first, capped at 50 entries. Each viewing carries a BSON `movieId`, a date, completion status, and rating. Optional `movieDismissals` contains BSON `movieId` and `expiresAt` pairs. Both rows exclude only entries with a future expiry before vector retrieval limits. |
| `viewings` | Standalone viewing event history | Event `_id`, `customerId`, BSON `movieId`, `viewedAt`, `completed`, and `rating`. The recommendation handlers read the embedded customer history. |

```mermaid
flowchart LR
    Form["Record viewing form"] --> Post["POST /viewing"]
    Post --> Txn["MongoDB transaction"]
    Txn --> Events["Insert into viewings"]
    Txn --> Customer["Upsert customer and prepend viewing"]
    Customer --> Recent["Keep latest 50 insertions"]
    Recent --> Seed["Read customer history for seed selection"]
    Seed --> Movies["Resolve movie IDs in movies"]
```

The transaction keeps the event and the embedded history consistent. The embedded array bounds the data read for a recommendation. The standalone event collection preserves history outside that bounded array. The UI offers ratings of −1, 0, and 1 and a separate completion checkbox. [Viewing handler](../src/endpoints/postViewing.js)

Dismissals expire after 30 elapsed days, with no cleanup job needed for eligibility. A dismissal or undo atomically prunes expired entries for that profile. Untimestamped legacy `dismissedMovieIds` become eligible immediately because their age is unknown; the next feedback write removes the old field.

## Search indexes and model integration

| Index | Definition | Usage |
| --- | --- | --- |
| `autocomplete_title` | MongoDB Search index on `movies.title` mapped as `autocomplete` and `string`. | The lexical branch combines title autocomplete and boosted title text. [Setup](../README.md#create-the-title-search-index) |
| `movie-recommendation` | MongoDB Vector Search index on `movies.fullplot` with `autoEmbed`, text modality, `voyage-4-lite`, and filter fields `_id` and `type`. | Semantic search and all recommendation paths submit plot text using `query.text`. [Index script](../Atlas/vectorIndex.js) |

Atlas generates embeddings from indexed plot text and from query text. Express uses the configured Voyage client at `https://ai.mongodb.com/v1` for explicit `rerank-2` calls in search, Because You Watched, and the single-favourite baseline. Search and Because You Watched share an instrumented reranker. The multi-seed row ranks in Atlas and exposes fusion metadata. [AutoEmbed decision](decisions/002-atlas-autoembed.md) · [Voyage client](../src/helpers/voyageai.js) · [Shared reranker](../src/services/voyageReranker.js)

The old trigger script remains as a stored-vector reference. The current index and query paths use AutoEmbed. Some Atlas helpers target `movie_recommendations`, so check the database name before running them. [Atlas scripts](../Atlas)

## API and frontend

All feature routes take `secret` as a query parameter. This shared secret supports the demo and does not provide per-user authentication. The root health route is public. [Route registration](../src/index.js)

| Route | Purpose | Current UI entry point |
| --- | --- | --- |
| `GET /` | API health | Local verification |
| `GET /movie?id=…` | Look up a movie by BSON ID | API only. Cards already carry details from search or recommendations. |
| `POST /viewing` | Record a viewing event and update recent customer history | Movie details form |
| `POST /find-by-plot` | Search by title or plot | [Search page](features/semantic-movie-search.md) |
| `POST /because-you-watched` | Similar titles from one watched or explicit seed | [Because you watched](features/because-you-watched.md) |
| `GET /personalized-recommendations?customerId=…` | Weighted recommendations from up to three seeds | [We think you'll love these](features/personalized-recommendations.md) |
| `GET /recommendation?customerId=…` | Single-favourite AutoEmbed and Voyage baseline returning one recommendation | Comparison and API use. The current home row calls the multi-seed endpoint. |

MongoDB participates at three points in the same request flow. It supplies history and catalogue documents, executes retrieval and fusion against the catalogue, and persists the viewing event and customer history together. The application owns the choice of seed, API contract, and any external rerank call. [Decision log](TECHNICAL_DECISIONS.md)

## Validation sources

Search has [candidate captures](../evaluation/candidates.json), [graded queries](../evaluation/queries.json), and [target queries](../evaluation/target_queries.json). Because You Watched has a [saved two-mode benchmark](../evaluation/pre-filter-benchmark/README.md). The multi-seed endpoint has a [comparison script](../evaluation/comparePersonalizedVsFavourite.js) and documented smoke results in its [feature guide](features/personalized-recommendations.md#validation-and-limitations). These serve different purposes from LangSmith traces.
