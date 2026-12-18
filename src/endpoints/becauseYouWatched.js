import { ObjectId } from 'mongodb';
import config from '../config.js';
import { getDB } from '../helpers/db.js';
import { activeDismissedIds } from '../helpers/dismissals.js';
import runVoyageRerank from '../services/voyageReranker.js';

const vectorSearchOptions = { limit: 50, numCandidates: 1000 };
const rerankLimit = 30;
const recommendationLimit = 10;

export const movieProjection = {
  title: 1,
  fullplot: 1,
  genres: 1,
  directors: 1,
  writers: 1,
  cast: 1,
  languages: 1,
  year: 1,
  type: 1,
  poster: 1
};

export default async function becauseYouWatched(req, res) {
  try {
    const { secret } = req.query;
    if (!secret || config.secret !== secret) {
      return res.status(403).json({ message: 'Forbidden. Must include correct secret.' });
    }

    const { movieId, customerId } = req.body || {};
    if (!movieId && !customerId) {
      return res.status(400).json({ error: 'movieId or customerId is required' });
    }

    const seedId = toObjectId(movieId);
    if (movieId && !seedId) {
      return res.status(400).json({ error: 'Invalid movieId' });
    }

    const db = await getDB();
    const movies = db.collection(config.moviesCollection);
    let viewedIds = [];
    let dismissedIds = [];

    // Customer history supplies exclusions even when the caller picks the seed movie.
    if (customerId) {
      const customer = await db.collection(config.customerCollection).findOne(
        { _id: customerId },
        { projection: { viewedMovies: 1, movieDismissals: 1 } }
      );
      dismissedIds = activeDismissedIds(customer);
      const viewedMovies = customer?.viewedMovies || [];
      if (viewedMovies.length === 0) {
        return res.status(404).json({ message: `No viewed movies for customer ${customerId}` });
      }

      viewedIds = viewedMovies.map(viewing => toObjectId(viewing.movieId)).filter(Boolean);
    }

    const watchedMovie = seedId
      ? await movies.findOne({ _id: seedId }, { projection: movieProjection })
      : await findSeedMovieWithFullplot(movies, viewedIds);

    if (!watchedMovie) {
      return seedId
        ? res.status(404).json({ error: 'Movie not found' })
        : res.status(404).json({ message: 'No suitable seed movie with fullplot' });
    }
    if (!watchedMovie.fullplot) {
      return res.status(400).json({ error: 'Movie does not have a fullplot' });
    }

    return res.status(200).json(await recommendFromMovie(movies, watchedMovie, [...viewedIds, ...dismissedIds]));
  } catch (error) {
    console.error('Because You Watched error:', error);
    return res.status(500).json({
      error: 'Failed to generate recommendations',
      message: error.message
    });
  }
}

// The benchmark calls the same pipeline with fixed exclusions and observes stage boundaries.
export async function recommendFromMovie(movies, watchedMovie, viewedIds, observe, { preFilter = true } = {}) {
  // Exclude watched IDs before Atlas applies the result limit. The benchmark can replay post-filtering.
  const searchPipeline = [
    {
      $vectorSearch: {
        index: config.moviesVectorIndex,
        path: 'fullplot',
        query: { text: watchedMovie.fullplot },
        ...vectorSearchOptions,
        ...(preFilter ? { filter: { _id: { $nin: [...viewedIds, watchedMovie._id] } } } : {})
      }
    },
    {
      $project: {
        ...movieProjection,
        vectorScore: { $meta: 'vectorSearchScore' }
      }
    }
  ];
  observe?.('vector:start');
  const vectorResults = await movies.aggregate(searchPipeline).toArray();
  observe?.('vector:end', vectorResults);

  observe?.('filter:start');
  const rankedCandidates = vectorResults.map((movie, index) => ({
    ...movie,
    vectorPosition: index + 1
  }));

  const eligibleCandidates = filterCandidates(rankedCandidates, watchedMovie, viewedIds);
  const voyageCandidates = eligibleCandidates
    .map(movie => ({
      ...movie,
      recommendationSignals: buildRecommendationSignals(watchedMovie, movie)
    }))
    .slice(0, rerankLimit);
  observe?.('filter:end', { eligibleCandidates, voyageCandidates });

  if (voyageCandidates.length === 0) {
    return {
      becauseYouWatched: { _id: watchedMovie._id, title: watchedMovie.title },
      recommendations: []
    };
  }

  // Send the strongest eligible vector matches to Voyage with plot and title metadata.
  const rerankInput = {
    query: `Recommend movies or series similar to this watched title.\n\n${describeMovie(watchedMovie)}`,
    candidates: voyageCandidates,
    documents: voyageCandidates.map(describeMovie),
    sourcePositionField: 'vectorPosition'
  };
  observe?.('rerank:start');
  const rerank = await runVoyageRerank(rerankInput);
  observe?.('rerank:end', rerank);

  const recommendations = rerank.results.slice(0, recommendationLimit).map((movie, index) => ({
    ...movieDetails(movie),
    fullplot: movie.fullplot,
    vectorScore: movie.vectorScore,
    vectorPosition: movie.vectorPosition,
    rerankScore: movie.rerankScore,
    rerankPosition: movie.rerankPosition,
    // A positive change means Voyage moved this candidate up.
    rankChange: movie.vectorPosition - movie.rerankPosition,
    recommendationPosition: index + 1,
    recommendationSignals: movie.recommendationSignals
  }));

  return {
    becauseYouWatched: movieDetails(watchedMovie),
    recommendationModel: {
      retrieval: 'MongoDB Vector Search + AutoEmbed',
      embedding: 'voyage-4-lite',
      reranker: rerank.model,
      candidateCounts: {
        vector: vectorResults.length,
        eligible: eligibleCandidates.length,
        sentToVoyage: voyageCandidates.length,
        returned: recommendations.length
      },
      vectorSearch: vectorSearchOptions,
      rankingPipeline: ['vectorSearch', 'eligibilityAndDeduplication', 'voyageRerank'],
      usage: rerank.usage
    },
    recommendations
  };
}

function toObjectId(value) {
  if (value instanceof ObjectId) {
    return value;
  }

  const id = value?.$oid || value;
  return id && ObjectId.isValid(id) ? new ObjectId(id) : null;
}

async function findSeedMovieWithFullplot(movies, viewedIds) {
  // Viewing history is stored newest first. Skip missing movies and movies without plots.
  for (const id of viewedIds) {
    const movie = await movies.findOne({ _id: id }, { projection: movieProjection });
    if (movie?.fullplot) {
      return movie;
    }
  }
  return null;
}

function filterCandidates(candidates, watchedMovie, viewedIds) {
  const excludedIds = new Set([...viewedIds, watchedMovie._id].map(id => id.toString()));
  const seenTitles = new Set([movieKey(watchedMovie)]);

  // Keep the first eligible copy of a title in vector-search order.
  return candidates.filter(movie => {
    const key = movieKey(movie);
    if (excludedIds.has(movie._id.toString()) || seenTitles.has(key) || !movie.title || !movie.fullplot) {
      return false;
    }

    seenTitles.add(key);
    return true;
  });
}

function movieKey(movie) {
  return `${movie.title}|${movie.year}|${movie.type}`;
}

// Metadata overlap is returned for diagnostics and has no effect on ranking.
function buildRecommendationSignals(watchedMovie, candidate) {
  return {
    sharedGenres: overlap(watchedMovie.genres, candidate.genres),
    sharedDirectors: overlap(watchedMovie.directors, candidate.directors),
    sharedWriters: overlap(watchedMovie.writers, candidate.writers),
    sharedCast: overlap(watchedMovie.cast, candidate.cast),
    sharedLanguages: overlap(watchedMovie.languages, candidate.languages),
    sameType: watchedMovie.type === candidate.type,
    yearDifference: watchedMovie.year && candidate.year
      ? Math.abs(watchedMovie.year - candidate.year)
      : null
  };
}

function overlap(watchedValues = [], candidateValues = []) {
  const normalize = value => String(value).trim().toLowerCase();
  const normalizedCandidates = new Set(candidateValues.filter(Boolean).map(normalize));
  return watchedValues.filter(value => normalizedCandidates.has(normalize(value)));
}

function describeMovie(movie) {
  return `
Title: ${movie.title}
Type: ${movie.type || ''}
Year: ${movie.year || ''}
Genres: ${(movie.genres || []).join(', ')}
Director: ${(movie.directors || []).join(', ')}
Writers: ${(movie.writers || []).join(', ')}
Cast: ${(movie.cast || []).slice(0, 4).join(', ')}

Plot:
${(movie.fullplot || '').slice(0, 800)}
`.trim();
}

function movieDetails(movie) {
  return {
    _id: movie._id,
    title: movie.title,
    year: movie.year,
    type: movie.type,
    poster: movie.poster,
    genres: movie.genres,
    directors: movie.directors,
    writers: movie.writers,
    cast: movie.cast,
    languages: movie.languages
  };
}
