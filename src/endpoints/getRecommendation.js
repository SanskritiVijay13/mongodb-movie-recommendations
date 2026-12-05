import getVoyageClient from '../helpers/voyageai.js';
import { getDB } from '../helpers/db.js';
import config from '../config.js';

const embeddingModel = 'voyage-4-lite';

async function getRecommendation(req, res) {
  const secret = req.query.secret;
  const customerId = req.query.customerId;
  if (!secret || config.secret !== secret) {
    return res.status(403).json({ message: 'Forbidden. Must include correct secret.' });
  } else {
    if (customerId) {
      try {
        const db = await getDB();
        const customerCollection = db.collection(config.customerCollection);

        // Single aggregation on customers to return both viewed movieIds and 
        // favourite movie info
        const favouritesPipeline = [
          { $match: { _id: customerId } },
          { $project: { viewedMovies: 1 } },
          {
            $facet: {
              viewedIds: [
                { $unwind: '$viewedMovies' },
                { $replaceRoot: { newRoot: '$viewedMovies' } },
                { $project: { movieId: 1 } },
                { $group: { _id: null, ids: { $addToSet: '$movieId' } } },
                { $project: { _id: 0, ids: 1 } }
              ],
              favourite: [
                { $unwind: '$viewedMovies' },
                {
                  $addFields: {
                    score: {
                      $add: [
                        '$viewedMovies.rating',
                        { $cond: ['$viewedMovies.completed', 0.5, 0] }
                      ]
                    }
                  }
                },
                { $sort: { score: -1, 'viewedMovies._id': 1 } },
                { $limit: 1 },
                { $replaceRoot: { newRoot: '$viewedMovies' } },
                {
                  $lookup: {
                    from: config.moviesCollection,
                    localField: 'movieId',
                    foreignField: '_id',
                    as: 'movie'
                  }
                },
                { $set: { movie: { $first: '$movie' } } },
                { $replaceRoot: { newRoot: '$movie' } },
                { $project: { 
                  _id: 1,
                  title: 1,
                  mostSimilar: 1,
                  fullplot: 1 } }
              ]
            }
          },
          {
            $project: {
              viewedMovieIds: { $ifNull: [ { $arrayElemAt: ['$viewedIds.ids', 0] }, [] ] },
              favouriteMovie: { $arrayElemAt: ['$favourite', 0] }
            }
          }
        ];

        const [aggResult] = await customerCollection.aggregate(favouritesPipeline).toArray();

        if (!aggResult) {
          console.error(`Customer with ID ${customerId} not found or has no view history.`);
          return res.status(404).json({ message: 'Customer not found or no viewed movies' });
        }

        const { viewedMovieIds = [], favouriteMovie = null } = aggResult;
        console.log('Viewed movie IDs:', viewedMovieIds);
        console.log('Favourite movie aggregation result:', favouriteMovie);

        if (viewedMovieIds.length === 0) {
          console.error(`Customer ID ${customerId} has no viewed movies.`);
          return res.status(404).json({ message: `No viewed movies for customer ${customerId}` });
        }

        if (typeof favouriteMovie?.fullplot !== 'string' || !favouriteMovie.fullplot.trim()) {
          return res.status(404).json({ message: 'No favourite movie with a plot found' });
        }

        const moviesCollection = db.collection(config.moviesCollection);
        const viewedIds = new Set(viewedMovieIds.map(String));

        // If we've already cached the most similar movie in the last X days,
        // then use that. This can reduce costs by reducing how often we need to do
        // a vector search.
        if (config.cacheSimilarMovies && favouriteMovie.mostSimilar?.embeddingModel === embeddingModel &&
          favouriteMovie.mostSimilar.ids?.length > 0 &&
          favouriteMovie?.mostSimilar?.lastUpdated > 
            Date.now() - config.recommendationTimeoutDays * 24 * 60 * 60 * 1000
        ) {
          console.log('Using cached most similar movie for recommendation.');
          // Fetch the first cached most similar movie that the customer hasn't already viewed
          const mostSimilarUnviewedMovieId = favouriteMovie.mostSimilar.ids.find(
            id => !viewedIds.has(String(id))
          );
          if (mostSimilarUnviewedMovieId) {
            const recommendedMovie = await moviesCollection.findOne(
              { _id: mostSimilarUnviewedMovieId },
              { projection: { fullplot_embedding: 0 } }
            );
            if (recommendedMovie) {
              return res.status(200).json({
                favourite: favouriteMovie,
                recommendation: recommendedMovie
              });
            }
          }
        }

        const filter = config.cacheSimilarMovies ? {
          // If the results are going to be used by other customers for this
          // favourite movie, then we just need to exclude the favourite movie
          // itself
          _id: { $ne: favouriteMovie._id },
          type: 'movie'
        } : {
          // If the results aren't being used by other customers, then we can
          // exclude all previously viewed movies for this customer
          _id: { $nin: viewedMovieIds },
          type: 'movie'
        };

        const vectorSearchPipeline = [
          {
            $vectorSearch: {
              filter,
              index: config.moviesVectorIndex,
              limit: 10,
              numCandidates: 100,
              path: 'fullplot',
              query: { text: favouriteMovie.fullplot }
            }
          },
          {
            $set: { score: { $meta: 'vectorSearchScore' } }
          },
          {
            $unset: ['fullplot_embedding']
          },
          // Filter out low-score results to avoid poor recommendations
          {
            $match: { score: { $gt: config.recommendationThreshold }}
          }
        ]

        const searchResults = await moviesCollection.aggregate(vectorSearchPipeline).toArray();

        if (searchResults.length === 0) {
          console.log('No suitable recommendation found based on favourite movie.');
          return res.status(404).json({ message: 'No recommendation found' });
        }

        console.log('Search results:', searchResults);

        const voyageClient = getVoyageClient();

        // Rerank the results using Voyage AI's reranking model, which may provide better
        // relevance ordering than just vector similarity alone
        const rerankResponse = await voyageClient.rerank({
          model: 'rerank-2',
          query: favouriteMovie.fullplot,
          documents: searchResults.map(doc => doc.fullplot)
        });

        const topRecommendations = rerankResponse.data.map(item => searchResults[item.index]);
        if (config.cacheSimilarMovies && topRecommendations.length > 0) {
          await moviesCollection.updateOne(
            { _id: favouriteMovie._id },
            {
              $set: {
                mostSimilar: {
                  ids: topRecommendations.map(movie => movie._id),
                  lastUpdated: new Date(),
                  embeddingModel
                }
              }
            }
          );
        }

        const recommendation = topRecommendations.find(movie => !viewedIds.has(String(movie._id)));
        if (!recommendation) {
          return res.status(404).json({ message: 'No recommendation found' });
        }

        return res.status(200).json({ favourite: favouriteMovie, recommendation });
      } catch (error) {
        console.error('Error fetching recommendation:', error);
        res.status(500).json({ message: 'Internal Server Error', error: error.message });
      }
    } else {
      res.status(400).json({ Error: 'No customerId provided' });
    }
  }
};

export default getRecommendation;