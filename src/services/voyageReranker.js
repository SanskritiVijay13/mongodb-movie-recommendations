import getVoyageClient from '../helpers/voyageai.js';

import {
  traceable,
  getCurrentRunTree
} from 'langsmith/traceable';


/*
 * ---------------------------------------------------------
 * Shared Voyage Reranker
 *
 * Used by:
 * - Movie Search
 * - Because You Watched
 *
 * candidates and documents MUST have the same order.
 * ---------------------------------------------------------
 */

const runVoyageRerank = traceable(
  async ({
    query,
    candidates,
    documents,
    sourcePositionField
  }) => {

    const voyageClient =
      getVoyageClient();


    const rerankResponse =
      await voyageClient.rerank({
        model: 'rerank-2',
        query,
        documents
      });


    /*
     * Send real Voyage token usage to LangSmith.
     */
    if (rerankResponse.usage?.totalTokens) {
      const runTree =
        getCurrentRunTree();

      if (runTree) {
        runTree.metadata = {
          usage_metadata: {
            total_tokens: rerankResponse.usage.totalTokens
          }
        };
      }
    }


    /*
     * Apply Voyage's new ordering.
     */
    const rerankedResults =
      rerankResponse.data.map(
        (item, position) => {

          const candidate =
            candidates[item.index];

          const rerankPosition =
            position + 1;

          const sourcePosition =
            candidate[sourcePositionField];

          return {
            ...candidate,

            rerankScore:
              item.relevanceScore,

            rerankPosition,

            rankChange:
              typeof sourcePosition === 'number'
                ? sourcePosition - rerankPosition
                : null
          };
        }
      );


    return {
      results:
        rerankedResults,

      model:
        rerankResponse.model,

      usage:
        rerankResponse.usage
    };
  },

  {
    name: 'Voyage Rerank',

    run_type: 'llm',

    metadata: {
      ls_provider: 'voyage',
      ls_model_name: 'rerank-2'
    },


    /*
     * Keep LangSmith input readable.
     *
     * Don't dump full plots/documents.
     */
    processInputs: inputs => ({
      query:
        inputs.query,

      candidateCount:
        inputs.candidates.length,

      sourcePositionField:
        inputs.sourcePositionField,

      candidates:
        inputs.candidates.map(
          candidate => ({
            title:
              candidate.title,

            sourcePosition:
              candidate[
                inputs.sourcePositionField
              ]
          })
        )
    }),


    /*
     * Compact LangSmith output.
     */
    processOutputs: outputs => ({
      model:
        outputs.model,

      totalTokens:
        outputs.usage?.totalTokens,

      resultCount:
        outputs.results.length,

      results:
        outputs.results.map(
          result => ({
            title:
              result.title,

            rerankPosition:
              result.rerankPosition,

            rankChange:
              result.rankChange,

            rerankScore:
              result.rerankScore
          })
        )
    })
  }
);


export default runVoyageRerank;