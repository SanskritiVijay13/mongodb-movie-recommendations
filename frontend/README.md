# MFLIX Frontend

Netflix-inspired React SPA for discovering movies with MongoDB Atlas Vector Search and Voyage AI.

## Features

- **Home rows**: Because you watched + We think you'll love these
- **Nav search**: Hybrid plot/title search with Voyage reranking
- **Movie details + record viewing**: Ratings and completion
- **Developer Mode**: Shows real ranking/model/latency fields from API responses (nothing fabricated)

## Prerequisites

- Node.js (v16 or higher)
- The backend server running on `http://localhost:3000`

## Installation

```bash
cd frontend
npm install
```

## Configuration

Create a `.env` file in the `frontend` directory with your API secret:

```bash
VITE_SECRET=secret123
```

Replace `secret123` with the same secret you configured in your backend.

**Note**: The secret defaults to `secret123` if not set, but it's recommended to use environment variables for production.

## Running the Application

```bash
npm run dev
```

The app will be available at `http://localhost:5173`

## Usage

1. Select a **Profile** in the navigation bar. The default ID is `customer1`. The home page automatically loads **Because you watched** and **We think you'll love these** when that profile has viewing history.
2. Enter a plot or title in the navigation search and select **Search**. Open a movie card to see its details.
3. Choose **Record viewing**, mark whether you finished the movie, and select **Liked**, **Neutral**, or **Disliked**. Choose **Record Viewing** to save. The home rows refresh after a successful save.
4. Turn on **Developer Mode** to inspect measured client latency and any model, candidate count, or ranking information available for the current results.
5. Choose **Not Interested** below a recommendation to hide that movie from both rows for the current profile for 30 days. **Undo** is available until you reload or leave the app, even if you switch profiles and later return. Expiry and Undo restore eligibility without forcing the movie into the ranking.

## API Endpoints Used

- `POST /find-by-plot` - Search movies by plot description
- `GET /personalized-recommendations` - Load the multi-seed **We think you'll love these** row
- `POST /because-you-watched` - Because you watched row (seed from customer history)
- `POST /viewing` - Record a movie viewing
- `PUT /movie-dismissal` and `DELETE /movie-dismissal` - Dismiss or undo for a profile

## Technology Stack

- React 18
- Vite
- CSS3 with modern gradients and animations

## Development

Run `npm test` from this directory with Node.js 20 or newer for the profile-switching and Undo lifecycle tests. They use a simulated API and require no backend or credentials.

The app uses Vite's proxy feature to forward API requests to the backend:

```javascript
// vite.config.js
proxy: {
  '/api': {
    target: 'http://localhost:3000',
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, '')
  }
}
```

All API calls use the `/api` prefix which gets proxied to `http://localhost:3000`.

## Building for Production

```bash
npm run build
```

The built files will be in the `dist` directory.

## Preview Production Build

```bash
npm run preview
```
