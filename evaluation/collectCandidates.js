import fs from 'fs';
import fetch from 'node-fetch';

const API_URL =
  'http://localhost:3000/find-by-plot?secret=secret123';

const queries = JSON.parse(
  fs.readFileSync(
    new URL('./judging_queries.json', import.meta.url),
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


async function collectCandidates() {
  const dataset = [];

  for (const testCase of queries) {
    console.log(
      `Collecting candidates for: "${testCase.query}"`
    );

    const response = await search(
      testCase.query
    );

    /*
     * The API returns final reranked order.
     * fusionPosition lets us recover the
     * MongoDB ordering too.
     */
    const candidates = response.allMatches.map(
      movie => ({
        title: movie.title,
        year: movie.year,
        type: movie.type,

        fusionPosition:
          movie.fusionPosition,

        rerankPosition:
          movie.rerankPosition,

        rerankScore:
          movie.rerankScore,

        /*
         * We will fill this manually.
         *
         * 3 = ideal
         * 2 = relevant
         * 1 = somewhat relevant
         * 0 = irrelevant
         */
        relevance: null
      })
    );

    dataset.push({
      query: testCase.query,
      queryType: testCase.queryType,
      candidates
    });
  }


  fs.writeFileSync(
    new URL('./candidates.json', import.meta.url),
    JSON.stringify(dataset, null, 2)
  );

  console.log(
    '\nCandidate dataset written to evaluation/candidates.json'
  );
}


collectCandidates()
  .catch(error => {
    console.error(
      'Candidate collection failed:',
      error
    );

    process.exit(1);
  });