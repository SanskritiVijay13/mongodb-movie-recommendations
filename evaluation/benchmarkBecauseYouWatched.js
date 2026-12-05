import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import dotenv from 'dotenv';
import { MongoClient, ObjectId } from 'mongodb';
import config from '../src/config.js';
import {
  movieProjection,
  recommendFromMovie
} from '../src/endpoints/becauseYouWatched.js';

dotenv.config({ quiet: true });
// Keep this run local and make latency independent of sending LangSmith traces.
process.env.LANGSMITH_TRACING = 'false';
process.env.LANGCHAIN_TRACING_V2 = 'false';

const [fixturePath = '-', outputDir = 'evaluation/post-filter-baseline', variant = 'post-filter'] = process.argv.slice(2);
const preFilter = variant === 'pre-filter';
const fixture = fixturePath === '-' ? null : JSON.parse(readFileSync(fixturePath, 'utf8'));
const scenarioSpecs = [
  { name: 'movie-only', min: 0, max: 0, size: 0 },
  { name: 'light', min: 1, max: 9, size: 5 },
  { name: 'moderate', min: 10, max: 29, size: 20 },
  { name: 'heavy', min: 30, max: 50, size: 50 },
  { name: 'similar-to-seed', min: 30, max: 30, size: 30 }
];
const warmups = 1;
const iterations = 5;
const runs = [];

function write(name, value) {
  writeFileSync(join(outputDir, name), JSON.stringify(value, null, 2) + '\n');
}

function movieScore(movie, vectorPosition = movie.vectorPosition) {
  return {
    id: movie._id.toString(),
    title: movie.title,
    vectorPosition,
    vectorScore: movie.vectorScore,
    rerankPosition: movie.rerankPosition,
    rerankScore: movie.rerankScore
  };
}

function safeError(error) {
  // SDK errors may contain connection details or request headers.
  const code = error.code ?? error.statusCode ?? error.status;
  return {
    name: error.constructor?.name,
    code: typeof code === 'number' || /^[A-Z0-9_]{1,30}$/.test(code ?? '') ? code : undefined,
    ...(error.codeName && /^[A-Za-z]{1,40}$/.test(error.codeName) ? { codeName: error.codeName } : {})
  };
}

async function measure(movies, seedId, scenario, iteration) {
  const excluded = new Set(scenario.excludedIds);
  const viewedIds = scenario.excludedIds.map(id => new ObjectId(id));
  const marks = {};
  const data = {};
  const started = performance.now();
  let response;
  let error;
  let stage = 'seed lookup';
  try {
    const seed = await movies.findOne({ _id: seedId }, { projection: movieProjection });
    if (!seed?.fullplot) throw new Error('Seed unavailable');
    response = await recommendFromMovie(movies, seed, viewedIds, (event, value) => {
      marks[event] = performance.now();
      data[event] = value;
      stage = event;
    }, { preFilter });
  } catch (failure) {
    error = { stage, ...safeError(failure) };
    if (preFilter && stage === 'vector:start') error.message = mongoErrorMessage(failure);
  }
  const total = performance.now() - started;
  const elapsed = phase => marks[phase + ':end'] === undefined
    ? null
    : marks[phase + ':end'] - marks[phase + ':start'];
  const vector = data['vector:end'];
  const filter = data['filter:end'];
  const rerank = data['rerank:end'];
  // Attribute the seed to other exclusions even if it appears in customer history.
  const watchedExcluded = vector?.filter(movie =>
    !seedId.equals(movie._id) && excluded.has(movie._id.toString())
  ).length;
  const run = {
    scenario: scenario.name,
    iteration,
    warmup: iteration === 0,
    status: error ? 'failed' : 'ok',
    ...(error ? { error } : {}),
    latencyMs: {
      vector: elapsed('vector'),
      postFilter: elapsed('filter'),
      rerank: elapsed('rerank'),
      total
    },
    counts: {
      retrieved: vector?.length ?? null,
      watchedExcluded: watchedExcluded ?? null,
      otherExcluded: filter ? vector.length - watchedExcluded - filter.eligibleCandidates.length : null,
      eligible: filter?.eligibleCandidates.length ?? null,
      sentToVoyage: marks['rerank:start'] !== undefined ? filter.voyageCandidates.length : filter ? 0 : null,
      returned: response?.recommendations.length ?? null
    },
    starvation: {
      fewerThan30Eligible: filter ? filter.eligibleCandidates.length < 30 : null,
      fewerThan10Returned: response ? response.recommendations.length < 10 : null
    },
    requests: {
      autoEmbedQueriesAttempted: Number(marks['vector:start'] !== undefined),
      voyageCallsAttempted: Number(marks['rerank:start'] !== undefined)
    },
    usage: { embedding: null, rerank: rerank?.usage ?? null },
    vectorResults: vector?.map((movie, index) => movieScore(movie, index + 1)) ?? null,
    voyageCandidateIds: filter?.voyageCandidates.map(movie => movie._id.toString()) ?? null,
    rerankedResults: rerank?.results.map(movie => movieScore(movie)) ?? null,
    recommendations: response?.recommendations.map(movie => movieScore(movie)) ?? null
  };
  runs.push(run);
  write('raw.json', runs);
  console.log(`${scenario.name} ${run.warmup ? 'warm-up' : iteration}: ${run.status}`,
    error ?? { totalMs: total.toFixed(1), ...run.counts });
  return run;
}

async function buildScenarios(db, movies, seedId, warmup) {
  const customers = await db.collection(config.customerCollection)
    .find({}, { projection: { 'viewedMovies.movieId': 1 } }).sort({ _id: 1 }).limit(100).toArray();
  const histories = customers.map(customer => [...new Set(
    (customer.viewedMovies ?? []).map(({ movieId }) => movieId?.$oid ?? movieId)
      .filter(id => ObjectId.isValid(id)).map(id => id.toString())
  )].filter(id => id !== seedId.toString()));

  // Use a seeded, repeatable background sample when a history band has no match.
  const pool = await movies.find({ fullplot: { $type: 'string', $ne: '' } }, { projection: { _id: 1 } })
    .sort({ _id: 1 }).limit(2000).toArray();
  const background = pool.map(movie => movie._id.toString()).filter(id => id !== seedId.toString())
    .map(id => ({ id, hash: createHash('sha256').update(`${seedId}:${id}`).digest('hex') }))
    .sort((a, b) => a.hash.localeCompare(b.hash)).map(({ id }) => id);
  const similar = warmup.vectorResults
    ? [...new Set(warmup.vectorResults.map(movie => movie.id))].filter(id => id !== seedId.toString())
    : [];
  return scenarioSpecs.map(({ name, min, max, size }) => {
    if (size === 0) return { name, source: 'explicit movie only', excludedIds: [] };
    if (name === 'similar-to-seed') {
      return {
        name,
        source: 'highest vector-ranked neighbours from movie-only warm-up',
        excludedIds: similar.length >= size ? similar.slice(0, size) : null
      };
    }

    const history = histories.find(ids => ids.length >= min && ids.length <= max);
    return {
      name,
      source: history ? 'existing customer history snapshot' : 'deterministic background sample',
      excludedIds: history ?? (background.length >= size ? background.slice(0, size) : null)
    };
  });
}

function stats(values) {
  const sorted = values.filter(value => value !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return {
    n: sorted.length,
    min: sorted[0],
    median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    max: sorted.at(-1)
  };
}

function summarize(scenarios) {
  return scenarios.map(scenario => {
    const measured = runs.filter(run => run.scenario === scenario.name && !run.warmup);
    const successful = measured.filter(run => run.status === 'ok');
    return {
      scenario: scenario.name,
      fixtureAvailable: scenario.excludedIds !== null,
      measured: measured.length,
      successful: successful.length,
      failed: measured.length - successful.length,
      latencyMs: Object.fromEntries(['vector', 'postFilter', 'rerank', 'total'].map(key =>
        [key, stats(successful.map(run => run.latencyMs[key]))])),
      counts: Object.fromEntries([
        'retrieved', 'watchedExcluded', 'otherExcluded', 'eligible', 'sentToVoyage', 'returned'
      ].map(key => [key, stats(successful.map(run => run.counts[key]))])),
      fewerThan30Eligible: successful.filter(run => run.starvation.fewerThan30Eligible).length,
      fewerThan10Returned: successful.filter(run => run.starvation.fewerThan10Returned).length
    };
  });
}

function mongoErrorMessage(error) {
  // Preserve Atlas diagnostics while redacting any configured credentials or connection strings.
  let message = String(error.message).replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[redacted URI]');
  for (const key of ['MONGODB_URI', 'VOYAGE_API_KEY', 'SECRET']) {
    const value = process.env[key];
    if (value) message = message.replaceAll(value, '[redacted]');
  }
  return message;
}

async function verifyPreFilters(movies, seedId, excludedId) {
  const [index] = await movies.listSearchIndexes(config.moviesVectorIndex).toArray();
  const preflight = {
    index: config.moviesVectorIndex,
    status: index?.status ?? 'MISSING',
    queryable: index?.queryable ?? false,
    fields: index?.latestDefinition?.fields,
    checks: []
  };
  write('preflight.json', preflight);
  console.log(`Atlas index ${preflight.index}: ${preflight.status}, queryable=${preflight.queryable}`);
  if (preflight.status !== 'READY' || !preflight.queryable) {
    throw new Error(`Index ${preflight.index} is ${preflight.status} (queryable=${preflight.queryable})`);
  }

  const seed = await movies.findOne({ _id: seedId }, { projection: { fullplot: 1 } });
  for (const [operator, operand] of [['$eq', seedId], ['$nin', [seedId, excludedId]]]) {
    try {
      const rows = await movies.aggregate([
        {
          $vectorSearch: {
            index: config.moviesVectorIndex,
            path: 'fullplot',
            query: { text: seed.fullplot },
            numCandidates: 1000,
            limit: 50,
            filter: { _id: { [operator]: operand } }
          }
        },
        { $project: { _id: 1 } }
      ]).toArray();
      const ids = rows.map(row => row._id.toString());
      const valid = operator === '$eq'
        ? ids.length === 1 && seedId.equals(ids[0])
        : ids.length > 0 && !ids.some(id => seedId.equals(id) || excludedId.equals(id));
      if (!valid) throw new Error(`${operator} returned unexpected IDs: ${JSON.stringify(ids)}`);
      preflight.checks.push({ operator, operand, status: 'passed', returnedIds: ids });
      console.log(`ObjectId ${operator} passed (${rows.length} result(s)).`);
    } catch (error) {
      preflight.checks.push({ operator, operand, status: 'failed', ...safeError(error), message: mongoErrorMessage(error) });
      throw error;
    } finally {
      write('preflight.json', preflight);
    }
  }
}

async function main() {
  if (!['post-filter', 'pre-filter'].includes(variant)) throw new Error(`Unknown variant: ${variant}`);
  if (preFilter && (!fixture || resolve(outputDir) === resolve('evaluation/post-filter-baseline'))) {
    throw new Error('Pre-filtering requires a saved fixture and a separate output directory');
  }
  const { MONGODB_URI, VOYAGE_API_KEY } = process.env;
  if (!MONGODB_URI || !VOYAGE_API_KEY) throw new Error('Set MONGODB_URI and VOYAGE_API_KEY');
  config.voyageAPIKey = VOYAGE_API_KEY;
  if (fixture?.index) config.moviesVectorIndex = fixture.index;
  const requestBudget = scenarioSpecs.length * (iterations + warmups);
  console.log(`Estimated calls: ${requestBudget} AutoEmbed queries and up to ${requestBudget} Voyage reranks, before retries.`);
  if (preFilter) console.log('Preflight adds up to two AutoEmbed queries and no Voyage calls.');
  mkdirSync(outputDir, { recursive: true });
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    const db = client.db(config.database);
    const movies = db.collection(config.moviesCollection);
    const seed = await movies.findOne(
      fixture ? { _id: new ObjectId(fixture.seed.id) } : { title: 'Toy Story', year: 1995, fullplot: { $type: 'string', $ne: '' } },
      { projection: { title: 1 }, sort: { _id: 1 } }
    );
    if (!seed) throw new Error('Seed unavailable');
    const seedId = seed._id;
    if (preFilter) {
      const neighbour = fixture.scenarios.find(scenario => scenario.name === 'similar-to-seed').excludedIds[0];
      await verifyPreFilters(movies, seedId, new ObjectId(neighbour));
    }
    const firstScenario = fixture?.scenarios[0] ?? { name: 'movie-only', excludedIds: [] };
    const firstWarmup = await measure(movies, seedId, firstScenario, 0);
    if (preFilter && firstWarmup.error?.stage === 'vector:start') {
      throw new Error(firstWarmup.error.message);
    }
    const scenarios = fixture?.scenarios ?? await buildScenarios(db, movies, seedId, firstWarmup);
    write('config.json', {
      timestamp: new Date().toISOString(),
      node: process.version,
      database: config.database,
      collection: config.moviesCollection,
      index: config.moviesVectorIndex,
      seed: { id: seedId.toString(), title: seed.title },
      pipeline: { embedding: 'voyage-4-lite', numCandidates: 1000, vectorLimit: 50, rerankLimit: 30, recommendationLimit: 10 },
      warmups,
      iterations,
      requestBudget: { autoEmbedQueries: requestBudget, voyageCallsAtMost: requestBudget, excludesSdkRetries: true },
      variant,
      scenarios
    });
    for (const scenario of scenarios) {
      if (scenario.excludedIds === null) continue;
      for (let iteration = scenario === scenarios[0] ? 1 : 0; iteration <= iterations; iteration++) {
        const run = await measure(movies, seedId, scenario, iteration);
        write('summary.json', summarize(scenarios));
        if (preFilter && run.error?.stage === 'vector:start') throw new Error(run.error.message);
      }
    }
    if (runs.some(run => run.status === 'failed') || scenarios.some(scenario => scenario.excludedIds === null)) {
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Benchmark stopped', safeError(error), preFilter ? mongoErrorMessage(error) : '');
  process.exitCode = 1;
});
