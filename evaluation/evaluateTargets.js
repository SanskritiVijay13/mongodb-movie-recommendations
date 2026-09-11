import fs from 'fs';
import fetch from 'node-fetch';

const API_URL =
  'http://localhost:3000/find-by-plot?secret=secret123';

const queries = JSON.parse(
  fs.readFileSync(
    new URL('./target_queries.json', import.meta.url),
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
      `Search failed for "${query}": ${response.status}`
    );
  }

  return response.json();
}

function isTarget(movie, target) {
  return (
    movie.title === target.title &&
    movie.year === target.year &&
    movie.type === target.type
  );
}

function getRank(results, target) {
  const index = results.findIndex(
    movie => isTarget(movie, target)
  );

  return index === -1 ? null : index + 1;
}

function reciprocalRank(rank) {
  return rank === null ? 0 : 1 / rank;
}

function hitAtK(rank, k) {
  return rank !== null && rank <= k ? 1 : 0;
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

function summarize(rows, label) {
  return {
    group: label,

    count: rows.length,

    fusionHit1:
      average(rows.map(x => x.fusionHit1)),

    rerankHit1:
      average(rows.map(x => x.rerankHit1)),

    fusionHit3:
      average(rows.map(x => x.fusionHit3)),

    rerankHit3:
      average(rows.map(x => x.rerankHit3)),

    fusionHit10:
      average(rows.map(x => x.fusionHit10)),

    rerankHit10:
      average(rows.map(x => x.rerankHit10)),

    fusionMRR:
      average(rows.map(x => x.fusionMRR)),

    rerankMRR:
      average(rows.map(x => x.rerankMRR))
  };
}

async function run() {
  const results = [];

  for (const testCase of queries) {
    console.log(
      `\nEvaluating: "${testCase.query}"`
    );

    const response = await search(
      testCase.query
    );

    /*
     * API returns results in Voyage reranked order.
     */
    const rerankResults =
      response.allMatches || [];

    /*
     * Rebuild the original MongoDB $rankFusion order.
     */
    const fusionResults =
      [...rerankResults].sort(
        (a, b) =>
          a.fusionPosition - b.fusionPosition
      );

    const fusionRank = getRank(
      fusionResults,
      testCase.target
    );

    const rerankRank = getRank(
      rerankResults,
      testCase.target
    );

    const row = {
      query:
        testCase.query,

      queryType:
        testCase.queryType,

      targetTitle:
        testCase.target.title,

      targetYear:
        testCase.target.year,

      fusionRank,

      rerankRank,

      rankChange:
        fusionRank !== null &&
        rerankRank !== null
          ? fusionRank - rerankRank
          : null,

      fusionHit1:
        hitAtK(fusionRank, 1),

      fusionHit3:
        hitAtK(fusionRank, 3),

      fusionHit10:
        hitAtK(fusionRank, 10),

      fusionMRR:
        reciprocalRank(fusionRank),

      rerankHit1:
        hitAtK(rerankRank, 1),

      rerankHit3:
        hitAtK(rerankRank, 3),

      rerankHit10:
        hitAtK(rerankRank, 10),

      rerankMRR:
        reciprocalRank(rerankRank)
    };

    results.push(row);

    console.table([row]);
  }

  /*
   * ----------------------------------------
   * OVERALL SUMMARY
   * ----------------------------------------
   */

  console.log(
    '\n========== OVERALL SUMMARY ==========\n'
  );

  console.table([
    {
      stage: 'MongoDB Fusion',

      hit1:
        average(
          results.map(x => x.fusionHit1)
        ),

      hit3:
        average(
          results.map(x => x.fusionHit3)
        ),

      hit10:
        average(
          results.map(x => x.fusionHit10)
        ),

      mrr:
        average(
          results.map(x => x.fusionMRR)
        )
    },

    {
      stage: 'Fusion + Voyage',

      hit1:
        average(
          results.map(x => x.rerankHit1)
        ),

      hit3:
        average(
          results.map(x => x.rerankHit3)
        ),

      hit10:
        average(
          results.map(x => x.rerankHit10)
        ),

      mrr:
        average(
          results.map(x => x.rerankMRR)
        )
    }
  ]);

  /*
   * ----------------------------------------
   * SUMMARY BY QUERY TYPE
   * ----------------------------------------
   */

  console.log(
    '\n========== SUMMARY BY QUERY TYPE ==========\n'
  );

  const queryTypes = [
    'title',
    'semantic',
    'mixed'
  ];

  const typeSummary =
    queryTypes.map(type => {
      const rows =
        results.filter(
          result =>
            result.queryType === type
        );

      return summarize(rows, type);
    });

  console.table(typeSummary);

  /*
   * ----------------------------------------
   * BIGGEST RERANK IMPROVEMENTS
   * ----------------------------------------
   */

  console.log(
    '\n========== BIGGEST RERANK IMPROVEMENTS ==========\n'
  );

  const improvements =
    results
      .filter(
        result =>
          result.fusionRank !== null &&
          result.rerankRank !== null &&
          result.rankChange > 0
      )
      .sort(
        (a, b) =>
          b.rankChange - a.rankChange
      )
      .map(result => ({
        query:
          result.query,

        queryType:
          result.queryType,

        target:
          result.targetTitle,

        fusionRank:
          result.fusionRank,

        rerankRank:
          result.rerankRank,

        rankChange:
          result.rankChange
      }));

  console.table(improvements);

  /*
   * ----------------------------------------
   * RERANK REGRESSIONS
   * ----------------------------------------
   */

  console.log(
    '\n========== RERANK REGRESSIONS ==========\n'
  );

  const regressions =
    results
      .filter(
        result =>
          result.fusionRank !== null &&
          result.rerankRank !== null &&
          result.rankChange < 0
      )
      .sort(
        (a, b) =>
          a.rankChange - b.rankChange
      )
      .map(result => ({
        query:
          result.query,

        queryType:
          result.queryType,

        target:
          result.targetTitle,

        fusionRank:
          result.fusionRank,

        rerankRank:
          result.rerankRank,

        rankChange:
          result.rankChange
      }));

  console.table(regressions);

  /*
   * ----------------------------------------
   * RETRIEVAL MISSES
   * ----------------------------------------
   */

  console.log(
    '\n========== RETRIEVAL MISSES ==========\n'
  );

  const retrievalMisses =
    results
      .filter(
        result =>
          result.fusionRank === null
      )
      .map(result => ({
        query:
          result.query,

        queryType:
          result.queryType,

        target:
          result.targetTitle,

        targetYear:
          result.targetYear
      }));

  console.table(retrievalMisses);

  /*
   * ----------------------------------------
   * TARGETS FOUND BUT OUTSIDE TOP 3
   * ----------------------------------------
   */

  console.log(
    '\n========== TARGETS OUTSIDE TOP 3 AFTER RERANK ==========\n'
  );

  const outsideTop3 =
    results
      .filter(
        result =>
          result.rerankRank !== null &&
          result.rerankRank > 3
      )
      .sort(
        (a, b) =>
          a.rerankRank - b.rerankRank
      )
      .map(result => ({
        query:
          result.query,

        queryType:
          result.queryType,

        target:
          result.targetTitle,

        fusionRank:
          result.fusionRank,

        rerankRank:
          result.rerankRank,

        rankChange:
          result.rankChange
      }));

  console.table(outsideTop3);
}

run()
  .catch(error => {
    console.error(
      'Evaluation failed:',
      error
    );

    process.exit(1);
  });