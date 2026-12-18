# MongoDB Movie Recommendation Engine
This project demonstrates movie search and recommendations using MongoDB Atlas Automated Embedding and Voyage AI reranking.

This repository includes both a backend API (Node.js/Express) and a frontend web application (React) for searching movies and getting personalized recommendations.

## Project context (agents & contributors)

Shared, concise docs for Cursor / Pstack / Codex (and humans):

- [`AGENTS.md`](AGENTS.md) — entry point and working rules
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — current implementation
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — done vs planned
- [`docs/TECHNICAL_DECISIONS.md`](docs/TECHNICAL_DECISIONS.md) — durable technical choices

This README remains the runbook for Atlas setup, env vars, and endpoint contracts.

## Endpoints
The application provides these endpoints:
- `GET movie`. Provide query parameters for `id` (`_id` of the document in the `movies` collection) and for `secret` (must match the value set in the backend). Returns the movie details.
- `POST viewing`. Provide query parameter for `secret` (must match the value set in the backend). Body contains details of the viewing being added:

```json
{
  "customerId": "customer1",
  "movieId": "573a13c6f29313caabd73051",
  "viewedAt": "2025-11-04T13:45:26.768Z",
  "completed": true, // Did the customer watch the movie to the end?
  "rating": -1 // -1 == dislike, 0 == neutral, 1 == like
}
```

- `POST /because-you-watched`. Pass `secret` as a query parameter and `customerId`, `movieId`, or both in the JSON body. The home page sends the profile ID to load **Because you watched**. The endpoint returns similar movies using Automated Embedding and Voyage AI reranking.
- `GET /recommendation`. Pass `customerId` and `secret` to get one recommendation based on the customer’s favourite movie. This is the single-favourite baseline.
- `GET /personalized-recommendations`. Pass `customerId` and `secret` to load **We think you’ll love these**. Returns up to 10 movies from weighted AutoEmbed searches over up to three viewed titles.
- `POST find-by-plot`. Provide query parameter for `secret` (must match the value set in the backend). Body contains the plot description:

```json
{
  "plot": "A young farm boy discovers he has special powers and joins a rebellion to fight an evil empire in space."
}
```

Returns the top matching movie and all matches (up to 10), reranked using Voyage AI's reranking model for improved accuracy. Response includes `topMatch` (best match), `allMatches` (array of all matches with `rerankScore` and `rerankPosition`), and the original `query`.

## Prerequisites
- A MongoDB Atlas cluster [you can spin up a free MongoDB Atlas cluster following these instructions](https://www.mongodb.com/docs/atlas/tutorial/deploy-free-tier-cluster/)
- A Voyage AI API key for reranking. [Voyage AI](https://www.voyageai.com/)

## Preparing your database
The application works from the data in the [`movies` collection of the `sample_mflix` database that you can automatically create in MongoDB Atlas](https://www.mongodb.com/docs/atlas/sample-data/sample-mflix/).

### Create the Automated Embedding index

`POST /find-by-plot`, `POST /because-you-watched`, and `GET /recommendation` send plain text to MongoDB Vector Search. Atlas uses `voyage-4-lite` to embed existing and updated `fullplot` values and incoming queries. [MongoDB Automated Embedding documentation](https://www.mongodb.com/docs/vector-search/crud-embeddings/automated-embedding/)

From the repository root, run `load("Atlas/vectorIndex.js")` in `mongosh` to create the index. The name must match `moviesVectorIndex` in the backend config. If you already have a manual vector index with that name, choose a different name in both the script and config. The `_id` filter field is required by `POST /because-you-watched`. [Index definition](Atlas/vectorIndex.js) · [Backend config](src/config.js)

### Create the title search index

`POST /find-by-plot` also uses the `autocomplete_title` MongoDB Search index for title matches.

```js
db.movies.createSearchIndex("autocomplete_title", "search", {
  mappings: {
    dynamic: false,
    fields: {
      title: [
        { type: "autocomplete" },
        { type: "string" }
      ]
    }
  }
})
```

Wait for both indexes to show `READY` before trying plot search.

## Running the application endpoints
### Environment variables
The application expects three environment variables to be set:
- `MONGODB_URI`. The connection string for your MongoDB Atlas cluster (including the database username and password). The IP address of the server where the endpoints will be running need to be included in the cluster's [IP Access List](https://www.mongodb.com/docs/atlas/security/ip-access-list/).
- `VOYAGE_API_KEY`. The backend uses this key to call the Voyage AI reranking API. Atlas manages embedding generation.
- `SECRET`. This can be any value, it will be used by any application using the endpoints.

### Configuring the application
[src/config.js](src/config.js) contains all of the settings that can be customised before starting the app (database and collection names, port numbers, development mode, etc.)

### Starting the Express server
```bash
npm install
npm start
```

## Frontend Web Application

The MFLIX home page loads recommendations for the selected **Profile**, which defaults to `customer1`.

- **Because you watched** shows similar titles based on your most recent viewing with a usable plot.
- **We think you’ll love these** combines recommendations from up to three positively scored viewings, with preference for seeds that add a genre.
- **Not Interested** hides a movie from both rows for the selected profile for 30 days. Use **Undo** before reloading or leaving the app to make it eligible sooner.
- Use the navigation search to enter a title or describe a plot. The results page shows the top match and other matches.
- Open a movie card, choose **Record viewing**, and save your completion status and rating. The home page refreshes its recommendations after you save. For a new profile, start by recording a viewing from search.
- Turn on **Developer Mode** to see measured client latency and available retrieval and ranking details.

### Running the Frontend

1. Ensure the backend server is running on `http://localhost:3000`
2. Create a `.env` file in the `frontend/` directory:

```bash
VITE_SECRET=secret123
```

(Replace `secret123` with your backend secret)

3. In a new terminal, navigate to the frontend directory and start the development server:

```bash
cd frontend
npm install
npm run dev
```

The frontend will be available at `http://localhost:5173`

For more details, see [frontend/README.md](frontend/README.md).

## Testing the endpoints
Run `npm test` with Node.js 20 or newer for the dismissal and undo HTTP regression. It starts the actual Express app with local MongoDB and Voyage boundary fixtures; no credentials or network services are required.

[Postman/Movies-local.postman_collection.json](Postman/Movies-local.postman_collection.json) contains a [Postman](https://www.postman.com/) collection that can be imported into Postman to test each of the endpoints.

`PUT /movie-dismissal?secret=<secret>` dismisses a movie for 30 days and `DELETE /movie-dismissal?secret=<secret>` undoes it early. Both accept a JSON body with a string `customerId` and a 24-character hexadecimal `movieId`. Both return `204 No Content` on success. Repeating a dismissal while it is active does not extend its expiry.

## Key pieces of code
### Connecting the endpoints to MongoDB
Resources are consumed whenever opening a new connection to MongoDB, and so it's wasteful to do so on every invocation of an endpoint. Instead, the application does so once when the application starts (and again if/when the connection is lost). This is performed by the `getDB` function in [src/helpers/db.js](src/helpers/db.js). 

`getDB` connects to MongoDB if there isn't already a connection, but returns the existing database connection if it exists.

`getDB` is invoked when the application starts, and then whenever an endpoint is called.

### Connecting to Voyage AI
The `getVoyageClient` funtion implemented in [src/helpers/voyageai.js](src/helpers/voyageai.js) returns a client connection to the Voyage AI API.

### `POST viewing` endpoint
This is implemented in [src/endpoints/postViewing.js](src/endpoints/postViewing.js) and should be used whenever a customer watches a new movie.

The endpoint adds a new object to the customer's document `viewedMovies` array representing the movie viewing. The object contains the `_id` of the new movie, together with a flag to indicate if the customer watched the movie to the end, when they watched it, and a rating (-1 === disliked, 1 === liked, 0 === didn't express a view).

```js
{
  _id: 'customer1',
  name: { first: 'John', last: 'Doe' },
  email: 'john.doe@example.com',
  viewedMovies: [
    {
      movieId: ObjectId('573a139af29313caabcef29d'),
      viewedAt: 2025-12-02T14:25:20.580Z,
      completed: true,
      rating: -1
    },
    {
      movieId: ObjectId('573a139af29313caabcf0324'),
      viewedAt: 2025-12-02T14:25:20.580Z,
      completed: true,
      rating: 1
    },
    {
      movieId: ObjectId('573a13e3f29313caabdbfc11'),
      viewedAt: 2025-12-02T14:25:20.580Z,
      completed: true,
      rating: -1
    },
    {
      movieId: ObjectId('573a13a0f29313caabd05069'),
      viewedAt: 2025-12-02T14:25:20.580Z,
      completed: true,
      rating: 0
    },
    {
      movieId: ObjectId('573a13b8f29313caabd4cdc1'),
      viewedAt: 2025-12-02T14:25:20.580Z,
      completed: false,
      rating: 1
    },
    ...
}
```

We only want to maintain the most recent fifty movies for each customer. This is achieved using this code:

```js
await customerCollection.updateOne(
  { _id: body.customerId },
  { 
    // Add the new viewing to the start of the array, keeping only the most recent 50
    $push: { viewedMovies: { $each: [viewingRecord], $position: 0, $slice: 50 } }
  }
);
```

This single call to MongoDB atomically:
- Finds the customer document for the provided `customerId`
- Adds the new viewing as the first element in the `viewedMovies` array in that document
- Removes any elements in the array after the fiftieth element (counted *after* the new element has been added)