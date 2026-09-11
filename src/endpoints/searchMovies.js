import runVoyageRerank from '../services/voyageReranker.js';
import { getDB } from '../helpers/db.js';
import config from '../config.js';

import {
  traceable
} from 'langsmith/traceable';


/*
 * ---------------------------------------------------------
 * MongoDB Hybrid Search
 * ---------------------------------------------------------
 */

const runHybridSearch = traceable(
  async ({ query, searchPipeline }) => {
    const db = await getDB();

    const moviesCollection =
      db.collection(config.moviesCollection);

    const searchResults =
      await moviesCollection
        .aggregate(searchPipeline)
        .toArray();


    /*
     * Save ranking before Voyage reranking.
     */
    return searchResults.map(
      (movie, index) => ({
        ...movie,

        fusionPosition:
          index + 1
      })
    );
  },

  {
    name: 'MongoDB Hybrid Search',

    run_type: 'retriever',


    /*
     * Only log useful search configuration.
     * Do not dump the entire aggregation pipeline.
     */
    processInputs: inputs => {
      const weights =
        inputs.searchPipeline?.[0]
          ?.$rankFusion
          ?.combination
          ?.weights || {};


      return {
        query:
          inputs.query,

        titleWeight:
          weights.titleSearch,

        plotWeight:
          weights.plotSearch,

        resultLimit:
          10
      };
    },


    /*
     * Only show ranking information in LangSmith.
     * Full movie objects are still returned to the app.
     */
    processOutputs: ({ outputs }) => ({
      resultCount:
        outputs.length,

      results:
        outputs.map(movie => ({
          title:
            movie.title,

          fusionPosition:
            movie.fusionPosition
        }))
    })
  }
);


/*
 * ---------------------------------------------------------
 * Parent LangSmith Trace
 *
 * Movie Search
 * ├── MongoDB Hybrid Search
 * └── Voyage Rerank
 * ---------------------------------------------------------
 */

const runMovieSearch = traceable(
  async ({ query, searchPipeline }) => {

    /*
     * 1. MongoDB retrieval
     */
    const candidates =
      await runHybridSearch({
        query,
        searchPipeline
      });


    if (candidates.length === 0) {
      return {
        candidates: [],
        results: [],
        rerankModel: null,
        rerankUsage: null
      };
    }


    /*
     * 2. Build documents Voyage will compare
     *    against the user's search query.
     */
    const rerankDocuments =
      candidates.map(
        movie => `
Title: ${movie.title}
Type: ${movie.type || ''}
Genres: ${(movie.genres || []).join(', ')}
Year: ${movie.year || ''}
Plot: ${movie.fullplot || ''}
`.trim()
      );


    /*
     * 3. Shared Voyage reranker
     *
     * fusionPosition represents the ranking
     * produced by MongoDB before reranking.
     */
    const rerank =
      await runVoyageRerank({
        query,

        candidates,

        documents:
          rerankDocuments,

        sourcePositionField:
          'fusionPosition'
      });


    return {
      candidates,

      results:
        rerank.results,

      rerankModel:
        rerank.model,

      rerankUsage:
        rerank.usage
    };
  },

  {
    name: 'Movie Search',


    /*
     * Parent trace only needs the user's query.
     */
    processInputs: inputs => ({
      query:
        inputs.query
    }),


    /*
     * Parent trace gives us a compact overview
     * of the final results.
     */
    processOutputs: outputs => ({
      topMatch:
        outputs.results?.[0]?.title ||
        null,

      resultCount:
        outputs.results?.length ||
        0,

      results:
        (outputs.results || []).map(
          movie => ({
            title:
              movie.title,

            fusionPosition:
              movie.fusionPosition,

            rerankPosition:
              movie.rerankPosition,

            rankChange:
              movie.rankChange,

            rerankScore:
              movie.rerankScore
          })
        )
    })
  }
);


/*
 * ---------------------------------------------------------
 * Express Endpoint
 * ---------------------------------------------------------
 */

async function searchMovies(req, res) {
  const secret =
    req.query.secret;

  const plot =
    req.body?.plot ||
    req.query.plot;


  /*
   * Validate secret
   */
  if (
    !secret ||
    config.secret !== secret
  ) {
    console.error(
      `Forbidden: incorrect or missing secret: received '${secret}'`
    );

    return res.status(403).json({
      message:
        'Forbidden. Must include correct secret.'
    });
  }


  /*
   * Validate search query
   */
  if (
    !plot ||
    plot.trim().length === 0
  ) {
    return res.status(400).json({
      message:
        'Search text is required'
    });
  }


  try {
    console.log(
      `Searching movies: "${plot.substring(0, 50)}..."`
    );


    /*
     * -----------------------------------------------------
     * HYBRID SEARCH
     *
     * Title Search
     *       +
     * AutoEmbed Vector Search on fullplot
     *       ↓
     * $rankFusion
     *       ↓
     * Top 10
     *       ↓
     * Shared Voyage Reranker
     * -----------------------------------------------------
     */

    const searchPipeline = [
      {
        $rankFusion: {
          input: {
            pipelines: {

              /*
               * 1. Title search
               */
              titleSearch: [
                {
                  $search: {
                    index:
                      'autocomplete_title',

                    compound: {
                      should: [

                        /*
                         * Partial / autocomplete
                         * title match
                         */
                        {
                          autocomplete: {
                            query:
                              plot,

                            path:
                              'title',

                            tokenOrder:
                              'sequential'
                          }
                        },


                        /*
                         * Strong lexical
                         * title match
                         */
                        {
                          text: {
                            query:
                              plot,

                            path:
                              'title',

                            score: {
                              boost: {
                                value:
                                  3
                              }
                            }
                          }
                        }
                      ],

                      minimumShouldMatch:
                        1
                    }
                  }
                },

                {
                  $limit:
                    20
                }
              ],


              /*
               * 2. Semantic plot search
               *
               * MongoDB Auto Embedding:
               *
               * query text
               *    ↓
               * voyage-4-lite
               *    ↓
               * vector
               *    ↓
               * Vector Search
               */
              plotSearch: [
                {
                  $vectorSearch: {
                    index:
                      config.moviesVectorIndex,

                    path:
                      'fullplot',

                    query: {
                      text:
                        plot
                    },

                    numCandidates:
                      100,

                    limit:
                      20
                  }
                }
              ]
            }
          },


          /*
           * Current experiment
           */
          combination: {
            weights: {
              titleSearch:
                0.4,

              plotSearch:
                0.6
            }
          }
        }
      },


      /*
       * Only rerank top 10 candidates.
       */
      {
        $limit:
          10
      },


      /*
       * Fields required by UI
       * and Voyage reranker.
       */
      {
        $project: {
          title:
            1,

          fullplot:
            1,

          year:
            1,

          type:
            1,

          cast:
            1,

          directors:
            1,

          genres:
            1,

          rated:
            1,

          poster:
            1,

          score: {
            $meta:
              'score'
          }
        }
      }
    ];


    /*
     * Execute traced search.
     */
    const searchRun =
      await runMovieSearch({
        query:
          plot,

        searchPipeline
      });


    const rerankedResults =
      searchRun.results;


    /*
     * No results
     */
    if (
      rerankedResults.length === 0
    ) {
      console.log(
        'No matching movies found.'
      );

      return res
        .status(404)
        .json({
          message:
            'No matching movies found'
        });
    }


    /*
     * Local debugging
     */
    console.table(
      rerankedResults.map(
        movie => ({
          title:
            movie.title,

          fusionPosition:
            movie.fusionPosition,

          rerankPosition:
            movie.rerankPosition,

          rankChange:
            movie.rankChange,

          rerankScore:
            movie.rerankScore
        })
      )
    );


    const topMatch =
      rerankedResults[0];


    console.log(
      `Top match after reranking: "${topMatch.title}" ` +
      `(rerank score: ${topMatch.rerankScore})`
    );


    console.log(
      'Voyage usage:',
      searchRun.rerankUsage
    );


    /*
     * API response
     */
    return res
      .status(200)
      .json({
        query:
          plot,

        topMatch,

        allMatches:
          rerankedResults
      });

  } catch (error) {
    console.error(
      'Error searching movies:',
      error
    );


    return res
      .status(500)
      .json({
        message:
          'Internal Server Error',

        error:
          error.message
      });
  }
}


export default searchMovies;