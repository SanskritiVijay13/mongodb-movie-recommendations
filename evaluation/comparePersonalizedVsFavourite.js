import { performance } from 'node:perf_hooks';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import config from '../src/config.js';

dotenv.config({ quiet: true });

async function request(base, route, customerId, secret) {
  const url = new URL(route, base);
  url.search = new URLSearchParams({ customerId, secret });
  const started = performance.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const body = await response.json();
    return { status: response.status, latencyMs: Math.round(performance.now() - started), body };
  } catch (error) {
    return { status: null, latencyMs: Math.round(performance.now() - started), error: error.name };
  }
}

function summarize(result, movies, watched) {
  return {
    status: result.status,
    latencyMs: result.latencyMs,
    count: movies.length,
    ids: movies.map(movie => movie._id),
    distinctGenres: [...new Set(movies.flatMap(movie => movie.genres ?? []))].sort(),
    exclusionViolations: movies.filter(movie => watched.has(String(movie._id))).map(movie => movie._id),
    ...(result.error ? { error: result.error } : {})
  };
}

async function main() {
  const fixtureArgs = process.argv.slice(2);
  if (!fixtureArgs.length || fixtureArgs.some(arg => !/^[^=]+=.+$/.test(arg))) {
    throw new Error('Expected fixture arguments in label=customerId form.');
  }
  const { MONGODB_URI, SECRET, API_BASE_URL = 'http://127.0.0.1:3000' } = process.env;
  if (!MONGODB_URI || !SECRET) throw new Error('Set MONGODB_URI and SECRET.');
  const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  try {
    const customers = client.db(config.database).collection(config.customerCollection);
    for (const fixture of fixtureArgs) {
      const separator = fixture.indexOf('=');
      const label = fixture.slice(0, separator);
      const customerId = fixture.slice(separator + 1);
      const customer = await customers.findOne({ _id: customerId }, { projection: { 'viewedMovies.movieId': 1 } });
      const watched = new Set((customer?.viewedMovies ?? []).map(({ movieId }) => String(movieId?.$oid ?? movieId)));
      const personalised = await request(API_BASE_URL, '/personalized-recommendations', customerId, SECRET);
      const favourite = await request(API_BASE_URL, '/recommendation', customerId, SECRET);
      const newer = summarize(personalised, personalised.body?.recommendations ?? [], watched);
      const older = summarize(favourite, favourite.body?.recommendation ? [favourite.body.recommendation] : [], watched);
      const oldIds = new Set(older.ids);
      const union = new Set([...oldIds, ...newer.ids]);
      const shared = newer.ids.filter(id => oldIds.has(id)).length;
      const comparable = newer.status === 200 && older.status === 200;

      console.log(JSON.stringify({
        fixture: label,
        watchedCount: watched.size,
        seeds: personalised.body?.seeds,
        personalized: newer,
        favourite: older,
        overlapCount: comparable ? shared : null,
        overlapPercentOfUnion: comparable && union.size ? 100 * shared / union.size : null
      }, null, 2));

      if ([newer, older].some(result =>
        ![200, 404].includes(result.status) || result.exclusionViolations.length > 0
      )) process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error('Comparison failed:', error.name,
    /^Expected fixture|^Set MONGODB_URI/.test(error.message) ? error.message : '');
  process.exitCode = 1;
});
