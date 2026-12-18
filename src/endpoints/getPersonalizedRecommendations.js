import { ObjectId } from 'mongodb';
import config from '../config.js';
import { getDB } from '../helpers/db.js';
import { activeDismissedIds } from '../helpers/dismissals.js';
import { movieProjection } from './becauseYouWatched.js';

const seedLimit = 3;
const recommendationLimit = 10;
const vectorSearch = { limit: 20, numCandidates: 200 };

export default async function getPersonalizedRecommendations(req, res) {
  const { customerId, secret } = req.query;
  if (!secret || secret !== config.secret) {
    return res.status(403).json({ message: 'Forbidden. Must include correct secret.' });
  }
  if (typeof customerId !== 'string' || !customerId.trim()) {
    return res.status(400).json({ message: 'customerId is required' });
  }

  try {
    const db = await getDB();
    const movies = db.collection(config.moviesCollection);
    const customer = await db.collection(config.customerCollection).findOne(
      { _id: customerId },
      { projection: { viewedMovies: 1, movieDismissals: 1 } }
    );
    const history = (customer?.viewedMovies ?? []).flatMap(viewing => {
      const id = viewing.movieId?.$oid ?? viewing.movieId;
      return ObjectId.isValid(id) ? [{ ...viewing, movieId: new ObjectId(id) }] : [];
    });
    const watched = new Map(history.map(({ movieId }) => [String(movieId), movieId]));
    const viewedIds = [...watched.values()];
    const excludedIds = [...viewedIds, ...activeDismissedIds(customer)];

    const viewedMovies = viewedIds.length
      ? await movies.find({ _id: { $in: viewedIds } }, { projection: movieProjection }).toArray()
      : [];
    const seeds = selectSeeds(history, viewedMovies);
    if (!seeds.length) {
      return res.status(404).json({ message: 'Record and rate a few viewings to unlock these recommendations.' });
    }

    const pipelines = {};
    const weights = {};
    for (const [index, seed] of seeds.entries()) {
      const name = `seed${index}`;
      weights[name] = seed.weight;
      pipelines[name] = [{
        $vectorSearch: {
          index: config.moviesVectorIndex,
          path: 'fullplot',
          query: { text: seed.fullplot },
          filter: { _id: { $nin: excludedIds }, type: 'movie' },
          ...vectorSearch
        }
      }];
    }

    const fused = await movies.aggregate([
      { $rankFusion: { input: { pipelines }, combination: { weights }, scoreDetails: true } },
      { $project: { ...movieProjection, fusedScore: { $meta: 'score' }, scoreDetails: { $meta: 'scoreDetails' } } }
    ]).toArray();

    // Keep the fusion order while rechecking IDs and eligibility before applying the row limit.
    const seen = new Set(excludedIds.map(String));
    const recommendations = [];
    for (const movie of fused) {
      const id = String(movie._id);
      if (seen.has(id) || movie.type !== 'movie' || !movie.title || !hasPlot(movie)) continue;
      seen.add(id);
      recommendations.push(movie);
      if (recommendations.length === recommendationLimit) break;
    }

    if (!recommendations.length) {
      return res.status(404).json({ message: 'No unwatched recommendations found for this profile yet.' });
    }
    return res.json({
      seeds: seeds.map(({ _id, title, preferenceScore, weight, genres }) => ({
        _id, title, preferenceScore, weight, genres
      })),
      recommendations,
      recommendationModel: {
        retrieval: 'MongoDB $rankFusion + AutoEmbed',
        embedding: 'voyage-4-lite',
        reranker: null,
        seedCount: seeds.length,
        vectorSearch,
        rankingPipeline: ['multiSeedVectorSearch', 'rankFusion', 'eligibility'],
        watchedExcludedCount: viewedIds.length
      }
    });
  } catch (error) {
    console.error('Personalized recommendations failed:', error);
    return res.status(500).json({ message: 'Could not load personalized recommendations.' });
  }
}

function hasPlot(movie) {
  return typeof movie?.fullplot === 'string' && movie.fullplot.trim().length > 0;
}

export function selectSeeds(history, movies) {
  const movieById = new Map(movies.map(movie => [String(movie._id), movie]));
  const eligible = history.flatMap(viewing => {
    const movie = movieById.get(String(viewing.movieId));
    const { rating, completed, viewedAt } = viewing;
    const preferenceScore = rating + (completed ? 0.5 : 0);
    if (!hasPlot(movie) || !Number.isFinite(rating) || rating === -1 || preferenceScore <= 0) return [];
    return [{
      ...movie,
      genres: movie.genres ?? [],
      preferenceScore,
      viewedAt: new Date(viewedAt).getTime() || 0
    }];
  });
  eligible.sort((a, b) => b.preferenceScore - a.preferenceScore || b.viewedAt - a.viewedAt);

  // After sorting, keep the strongest viewing for each movie. Stable ties follow history order.
  const seen = new Set();
  const remaining = eligible.filter(movie => {
    const id = String(movie._id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const picked = remaining.splice(0, 1);
  const genres = new Set(picked[0]?.genres);
  while (picked.length < seedLimit && remaining.length) {
    const diverseIndex = remaining.findIndex(movie => movie.genres.some(genre => !genres.has(genre)));
    const [movie] = remaining.splice(Math.max(diverseIndex, 0), 1);
    picked.push(movie);
    for (const genre of movie.genres) genres.add(genre);
  }

  const total = picked.reduce((sum, seed) => sum + seed.preferenceScore, 0);
  return picked.map(seed => ({ ...seed, weight: seed.preferenceScore / total }));
}
