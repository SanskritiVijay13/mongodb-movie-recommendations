import fetch from 'node-fetch';
import fs from 'fs';

import {
  hitAtK,
  recallAtK,
  reciprocalRank,
  ndcgAtK
} from './metrics.js';


const API_URL =
  'http://localhost:3000/find-by-plot?secret=secret123';


const queries = JSON.parse(
  fs.readFileSync(
    new URL('./queries.json', import.meta.url),
    'utf8'
  )
);


async function search(query) {
  const response = await fetch(API_URL, {
    method: 'POST',

    headers: {
      'Content-Type': 'application/json'
    },

    body: JSON.stringify({
      plot: query
    })
  });


  if (!response.ok) {
    throw new Error(
      `Search failed: ${response.status}`
    );
  }


  return response.json();
}


function average(values) {
  if (values.length === 0) {
    return 0;
  }

  return (
    values.reduce((sum, value) => sum + value, 0) /
    values.length
  );
}


async function runEvaluation() {
  const allResults = [];


  for (const testCase of queries) {
    console.log(
      `\nEvaluating: "${testCase.query}"`
    );


    const response =
      await search(testCase.query);


    /*
     * API returns results in reranked order.
     */
    const rerankResults =
      response.allMatches;


    /*
     * Rebuild the original $rankFusion ranking
     * using fusionPosition.
     */
    const fusionResults =
      [...response.allMatches]
        .sort(
          (a, b) =>
            a.fusionPosition -
            b.fusionPosition
        );


    const result = {
      query:
        testCase.query,

      queryType:
        testCase.queryType,


      // -----------------------------
      // MongoDB fusion metrics
      // -----------------------------

      fusionHit1:
        hitAtK(
          fusionResults,
          testCase.relevance,
          1
        ),

      fusionHit3:
        hitAtK(
          fusionResults,
          testCase.relevance,
          3
        ),

      fusionRecall10:
        recallAtK(
          fusionResults,
          testCase.relevance,
          10
        ),

      fusionMRR:
        reciprocalRank(
          fusionResults,
          testCase.relevance
        ),

      fusionNDCG10:
        ndcgAtK(
          fusionResults,
          testCase.relevance,
          10
        ),


      // -----------------------------
      // Voyage rerank metrics
      // -----------------------------

      rerankHit1:
        hitAtK(
          rerankResults,
          testCase.relevance,
          1
        ),

      rerankHit3:
        hitAtK(
          rerankResults,
          testCase.relevance,
          3
        ),

      rerankMRR:
        reciprocalRank(
          rerankResults,
          testCase.relevance
        ),

      rerankNDCG10:
        ndcgAtK(
          rerankResults,
          testCase.relevance,
          10
        )
    };


    allResults.push(result);


    console.table([result]);
  }


  console.log('\n========== SUMMARY ==========\n');


  console.table([
    {
      stage: 'MongoDB Fusion',

      hit1:
        average(
          allResults.map(x => x.fusionHit1)
        ),

      hit3:
        average(
          allResults.map(x => x.fusionHit3)
        ),

      recall10:
        average(
          allResults.map(x => x.fusionRecall10)
        ),

      mrr:
        average(
          allResults.map(x => x.fusionMRR)
        ),

      ndcg10:
        average(
          allResults.map(x => x.fusionNDCG10)
        )
    },

    {
      stage: 'Fusion + Voyage Rerank',

      hit1:
        average(
          allResults.map(x => x.rerankHit1)
        ),

      hit3:
        average(
          allResults.map(x => x.rerankHit3)
        ),

      recall10: '-',

      mrr:
        average(
          allResults.map(x => x.rerankMRR)
        ),

      ndcg10:
        average(
          allResults.map(x => x.rerankNDCG10)
        )
    }
  ]);
}


runEvaluation()
  .catch(error => {
    console.error(
      'Evaluation failed:',
      error
    );

    process.exit(1);
  });