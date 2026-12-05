import { ObjectId } from 'mongodb';

import runVoyageRerank from '../services/voyageReranker.js';
import { getDB } from '../helpers/db.js';
import config from '../config.js';


/*
 * =========================================================
 * HELPERS
 * =========================================================
 */

function movieKey(movie) {
  return `${movie.title}|${movie.year}|${movie.type}`;
}


function normalizeValues(values = []) {
  return [
    ...new Set(
      values
        .filter(Boolean)
        .map(value =>
          String(value)
            .trim()
            .toLowerCase()
        )
    )
  ];
}


function overlap(a = [], b = []) {
  const normalizedB =
    new Set(
      normalizeValues(b)
    );

  return a.filter(value =>
    normalizedB.has(
      String(value)
        .trim()
        .toLowerCase()
    )
  );
}


/*
 * =========================================================
 * RECOMMENDATION DIAGNOSTICS
 * =========================================================
 *
 * IMPORTANT:
 *
 * These signals are NOT used for ranking.
 *
 * We keep them only so we can inspect recommendations
 * later and evaluate whether metadata would actually
 * improve retrieval.
 */

function buildRecommendationSignals(
  watchedMovie,
  candidate
) {
  return {
    sharedGenres:
      overlap(
        watchedMovie.genres,
        candidate.genres
      ),

    sharedDirectors:
      overlap(
        watchedMovie.directors,
        candidate.directors
      ),

    sharedWriters:
      overlap(
        watchedMovie.writers,
        candidate.writers
      ),

    sharedCast:
      overlap(
        watchedMovie.cast,
        candidate.cast
      ),

    sharedLanguages:
      overlap(
        watchedMovie.languages,
        candidate.languages
      ),

    sameType:
      watchedMovie.type ===
      candidate.type,

    yearDifference:
      watchedMovie.year &&
      candidate.year
        ? Math.abs(
            watchedMovie.year -
            candidate.year
          )
        : null
  };
}


const movieProjection = {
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


function toObjectId(value) {
  if (value instanceof ObjectId) {
    return value;
  }

  const hex =
    value?.$oid ||
    value;

  if (
    !hex ||
    !ObjectId.isValid(hex)
  ) {
    return null;
  }

  return new ObjectId(hex);
}


async function findSeedMovieWithFullplot(
  moviesCollection,
  movieIds
) {
  for (const movieId of movieIds) {
    const movie =
      await moviesCollection.findOne(
        { _id: movieId },
        { projection: movieProjection }
      );

    if (movie?.fullplot) {
      return movie;
    }
  }

  return null;
}


/*
 * =========================================================
 * ENDPOINT
 * =========================================================
 */

export default async function becauseYouWatched(
  req,
  res
) {
  try {

    /*
     * =====================================================
     * AUTH
     * =====================================================
     */

    const secret =
      req.query.secret;


    if (
      !secret ||
      config.secret !== secret
    ) {
      return res
        .status(403)
        .json({
          message:
            'Forbidden. Must include correct secret.'
        });
    }


    /*
     * =====================================================
     * INPUT
     *
     * Accept customerId and/or movieId:
     * - customerId only → seed from newest viewing with fullplot
     * - movieId only → current title-only behaviour
     * - both → use movieId as seed, exclude that customer's viewed set
     * =====================================================
     */

    const {
      movieId,
      customerId
    } = req.body || {};


    if (!movieId && !customerId) {
      return res
        .status(400)
        .json({
          error:
            'movieId or customerId is required'
        });
    }


    if (
      movieId &&
      !ObjectId.isValid(
        movieId?.$oid || movieId
      )
    ) {
      return res
        .status(400)
        .json({
          error:
            'Invalid movieId'
        });
    }


    const db =
      await getDB();


    const moviesCollection =
      db.collection(
        config.moviesCollection
      );


    /*
     * =====================================================
     * 1. RESOLVE SEED MOVIE (+ optional viewed exclusion)
     * =====================================================
     */

    let viewedIds = [];
    let watchedMovie = null;


    if (customerId) {
      const customerCollection =
        db.collection(
          config.customerCollection
        );

      const customer =
        await customerCollection.findOne(
          { _id: customerId },
          { projection: { viewedMovies: 1 } }
        );

      const viewedMovies =
        customer?.viewedMovies || [];

      if (viewedMovies.length === 0) {
        return res
          .status(404)
          .json({
            message:
              `No viewed movies for customer ${customerId}`
          });
      }

      viewedIds =
        viewedMovies
          .map(viewing =>
            toObjectId(viewing.movieId)
          )
          .filter(Boolean);


      if (movieId) {
        const seedId =
          toObjectId(movieId);

        watchedMovie =
          await moviesCollection.findOne(
            { _id: seedId },
            { projection: movieProjection }
          );

        if (!watchedMovie) {
          return res
            .status(404)
            .json({
              error:
                'Movie not found'
            });
        }

        if (!watchedMovie.fullplot) {
          return res
            .status(400)
            .json({
              error:
                'Movie does not have a fullplot'
            });
        }
      } else {
        watchedMovie =
          await findSeedMovieWithFullplot(
            moviesCollection,
            viewedIds
          );

        if (!watchedMovie) {
          return res
            .status(404)
            .json({
              message:
                'No suitable seed movie with fullplot'
            });
        }
      }
    } else {
      const seedId =
        toObjectId(movieId);

      watchedMovie =
        await moviesCollection.findOne(
          { _id: seedId },
          { projection: movieProjection }
        );

      if (!watchedMovie) {
        return res
          .status(404)
          .json({
            error:
              'Movie not found'
          });
      }

      if (!watchedMovie.fullplot) {
        return res
          .status(400)
          .json({
            error:
              'Movie does not have a fullplot'
          });
      }
    }


    const excludeIds = [
      ...viewedIds,
      watchedMovie._id
    ];


    const excludeIdStrings =
      new Set(
        excludeIds.map(id =>
          id.toString()
        )
      );


    /*
     * =====================================================
     * 2. VECTOR RETRIEVAL
     * =====================================================
     *
     * Broad candidate generation.
     *
     * Vector search is responsible for recall.
     *
     * We retrieve 50 results so that Voyage gets access
     * to relevant movies that may be deeper in the ANN
     * result set.
     *
     * Viewed-title exclusion for customer-scoped requests
     * happens in eligibility below. The AutoEmbed index on
     * path `fullplot` does not accept `_id` as a vector
     * search filter in the current Atlas index definition.
     */

    const searchPipeline = [
      {
        $vectorSearch: {
          index:
            config.moviesVectorIndex,

          path:
            'fullplot',

          query: {
            text:
              watchedMovie.fullplot
          },

          numCandidates:
            1000,

          limit:
            50
        }
      },


      {
        $project: {
          ...movieProjection,

          vectorScore: {
            $meta:
              'vectorSearchScore'
          }
        }
      }
    ];


    const rawVectorResults =
      await moviesCollection
        .aggregate(
          searchPipeline
        )
        .toArray();


    /*
     * Preserve original vector position.
     *
     * This is useful for evaluating how much Voyage
     * changes the original retrieval ranking.
     */

    const vectorResults =
      rawVectorResults.map(
        (movie, index) => ({
          ...movie,

          vectorPosition:
            index + 1
        })
      );


    /*
     * =====================================================
     * 3. ELIGIBILITY + DEDUPLICATION
     * =====================================================
     *
     * Only hard rules live here.
     *
     * We do NOT filter by:
     *
     * - genre
     * - director
     * - writer
     * - cast
     * - year
     *
     * Those are relevance signals, not eligibility rules.
     */

    const seen =
      new Set();


    const watchedKey =
      movieKey(
        watchedMovie
      );


    const eligibleCandidates =
      vectorResults.filter(
        movie => {

          /*
           * Exclude seed and (when customer-scoped) already-viewed titles.
           */
          if (
            excludeIdStrings.has(
              movie._id.toString()
            )
          ) {
            return false;
          }


          const key =
            movieKey(movie);


          /*
           * Exclude duplicate copy of the watched title.
           */
          if (
            key === watchedKey
          ) {
            return false;
          }


          /*
           * Exclude duplicate recommendation candidate.
           */
          if (
            seen.has(key)
          ) {
            return false;
          }


          /*
           * Voyage needs meaningful text to rerank.
           */
          if (
            !movie.title ||
            !movie.fullplot
          ) {
            return false;
          }


          seen.add(key);

          return true;
        }
      );


    /*
     * =====================================================
     * 4. ADD DIAGNOSTIC METADATA
     * =====================================================
     *
     * IMPORTANT:
     *
     * This does NOT affect candidate ordering.
     *
     * Candidate ordering is still exactly the vector
     * search ordering.
     */

    const candidatesWithSignals =
      eligibleCandidates.map(
        movie => ({
          ...movie,

          recommendationSignals:
            buildRecommendationSignals(
              watchedMovie,
              movie
            )
        })
      );


    /*
     * =====================================================
     * 5. SELECT VOYAGE CANDIDATES
     * =====================================================
     *
     * No metadata pre-ranking.
     *
     * We simply take the highest ranked 30 candidates
     * returned by MongoDB Vector Search after eligibility
     * filtering.
     */

    const voyageCandidates =
      candidatesWithSignals
        .slice(
          0,
          30
        );


    if (
      voyageCandidates.length === 0
    ) {
      return res
        .status(200)
        .json({
          becauseYouWatched: {
            _id:
              watchedMovie._id,

            title:
              watchedMovie.title
          },

          recommendations: []
        });
    }


    /*
     * =====================================================
     * 6. BUILD COMPACT VOYAGE QUERY
     * =====================================================
     */

    const rerankQuery = `
Recommend movies or series similar to this watched title.

Title: ${watchedMovie.title}
Type: ${watchedMovie.type || ''}
Year: ${watchedMovie.year || ''}
Genres: ${(watchedMovie.genres || []).join(', ')}
Director: ${(watchedMovie.directors || []).join(', ')}
Writers: ${(watchedMovie.writers || []).join(', ')}
Cast: ${(watchedMovie.cast || []).slice(0, 4).join(', ')}

Plot:
${watchedMovie.fullplot.slice(0, 800)}
`.trim();


    /*
     * =====================================================
     * 7. BUILD VOYAGE DOCUMENTS
     * =====================================================
     *
     * Voyage can consider metadata as part of its semantic
     * relevance judgement.
     *
     * We are simply no longer applying our own arbitrary
     * metadata weights before Voyage.
     */

    const rerankDocuments =
      voyageCandidates.map(
        movie => `
Title: ${movie.title}
Type: ${movie.type || ''}
Year: ${movie.year || ''}
Genres: ${(movie.genres || []).join(', ')}
Director: ${(movie.directors || []).join(', ')}
Writers: ${(movie.writers || []).join(', ')}
Cast: ${(movie.cast || []).slice(0, 4).join(', ')}

Plot:
${(movie.fullplot || '').slice(0, 800)}
`.trim()
      );


    /*
     * =====================================================
     * 8. VOYAGE RERANK
     * =====================================================
     *
     * Voyage now compares directly against vectorPosition.
     *
     * This makes evaluation very clean:
     *
     * MongoDB Vector Rank
     *        ↓
     * Voyage Rank
     */

    const rerank =
      await runVoyageRerank({
        query:
          rerankQuery,

        candidates:
          voyageCandidates,

        documents:
          rerankDocuments,

        sourcePositionField:
          'vectorPosition'
      });


    /*
     * =====================================================
     * 9. TAKE FINAL TOP 10
     * =====================================================
     *
     * No additional hand-written ranking logic.
     */

    const finalResults =
      rerank.results
        .slice(
          0,
          10
        );


    /*
     * =====================================================
     * 10. BUILD RESPONSE
     * =====================================================
     */

    const recommendations =
      finalResults.map(
        (movie, index) => ({
          _id:
            movie._id,

          title:
            movie.title,

          year:
            movie.year,

          type:
            movie.type,

          poster:
            movie.poster,

          fullplot:
            movie.fullplot,

          genres:
            movie.genres,

          directors:
            movie.directors,

          writers:
            movie.writers,

          cast:
            movie.cast,

          languages:
            movie.languages,


          /*
           * ----------------------------
           * MongoDB retrieval
           * ----------------------------
           */

          vectorScore:
            movie.vectorScore,

          vectorPosition:
            movie.vectorPosition,


          /*
           * ----------------------------
           * Voyage reranking
           * ----------------------------
           */

          rerankScore:
            movie.rerankScore,

          rerankPosition:
            movie.rerankPosition,


          /*
           * Positive:
           * Voyage promoted this candidate.
           *
           * Negative:
           * Voyage demoted this candidate.
           */
          rankChange:
            movie.vectorPosition -
            movie.rerankPosition,


          /*
           * Final returned position.
           *
           * Currently identical to rerankPosition for
           * top-10 results because there is no additional
           * ranking/diversity stage.
           */
          recommendationPosition:
            index + 1,


          /*
           * Diagnostic only.
           *
           * Does NOT affect ranking.
           */
          recommendationSignals:
            movie.recommendationSignals
        })
      );


    /*
     * =====================================================
     * 11. RESPONSE
     * =====================================================
     */

    return res
      .status(200)
      .json({

        becauseYouWatched: {
          _id:
            watchedMovie._id,

          title:
            watchedMovie.title,

          year:
            watchedMovie.year,

          type:
            watchedMovie.type,

          poster:
            watchedMovie.poster,

          genres:
            watchedMovie.genres,

          directors:
            watchedMovie.directors,

          writers:
            watchedMovie.writers,

          cast:
            watchedMovie.cast,

          languages:
            watchedMovie.languages
        },


        recommendationModel: {
          retrieval:
            'MongoDB Vector Search + AutoEmbed',

          embedding:
            'voyage-4-lite',

          reranker:
            rerank.model,


          candidateCounts: {
            vector:
              rawVectorResults.length,

            eligible:
              eligibleCandidates.length,

            sentToVoyage:
              voyageCandidates.length,

            returned:
              recommendations.length
          },


          vectorSearch: {
            limit:
              50,

            numCandidates:
              1000
          },


          rankingPipeline: [
            'vectorSearch',
            'eligibilityAndDeduplication',
            'voyageRerank'
          ],


          usage:
            rerank.usage
        },


        recommendations
      });


  } catch (error) {

    console.error(
      'Because You Watched error:',
      error
    );


    return res
      .status(500)
      .json({
        error:
          'Failed to generate recommendations',

        message:
          error.message
      });
  }
}