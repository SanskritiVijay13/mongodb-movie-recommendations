import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MongoClient, ObjectId } from 'mongodb';
import config from '../../src/config.js';
import getVoyageClient from '../../src/helpers/voyageai.js';

const id = n => new ObjectId(n.toString(16).padStart(24, '0'));
const movies = Array.from({ length: 60 }, (_, n) => ({
  _id: id(n + 1), title: `Fixture movie ${n + 1}`, fullplot: 'A fixture plot',
  type: 'movie', genres: [n % 2 ? 'Comedy' : 'Drama']
}));
const history = movies.slice(-3).map(movie => ({ movieId: movie._id, rating: 1 }));
const profiles = new Map(['customer1', 'customer2'].map(name => [name, { viewedMovies: history }]));
profiles.get('customer1').dismissedMovieIds = [id(1)];
if (process.env.FIXTURE_CLOCK) {
  Date.now = () => Number(readFileSync(process.env.FIXTURE_CLOCK, 'utf8'));
}

let realCustomers;
if (process.env.FIXTURE_MONGODB_URI) {
  const uri = process.env.FIXTURE_MONGODB_URI;
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+$/);
  const client = await new MongoClient(uri).connect();
  realCustomers = client.db(`mflix_fixture_${process.pid}`).collection('customers');
  await realCustomers.insertMany([...profiles].map(([_id, profile]) => ({ _id, ...profile })));
}

config.devPort = Number(process.env.FIXTURE_PORT || 13881);
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1';
process.env.SECRET = 'fixture';
process.env.VOYAGE_API_KEY = 'fixture';
config.voyageAPIKey = 'fixture';
getVoyageClient().rerank = async ({ documents }) => ({
  model: 'fixture', data: documents.map((_, index) => ({ index, relevanceScore: 1 }))
});

MongoClient.prototype.connect = async function () { return this; };
MongoClient.prototype.db = () => ({
  collection(name) {
    if (name === config.customerCollection) return realCustomers ?? {
      async findOne({ _id }, { projection }) {
        const profile = profiles.get(_id);
        return profile && Object.fromEntries(Object.entries(profile).filter(([key]) => projection[key]));
      },
      async updateOne({ _id }, update, { upsert }) {
        if (!profiles.has(_id) && upsert) profiles.set(_id, {});
        const profile = profiles.get(_id);
        if (!profile) return;
        const { movieDismissals } = update[0].$set;
        const put = movieDismissals.$let;
        const cond = (put?.vars.active ?? movieDismissals).$filter.cond;
        const cutoff = (put ? cond : cond.$and[0]).$gt[1];
        const removed = put ? null : cond.$and[1].$ne[1];
        const entries = (profile.movieDismissals ?? [])
          .filter(entry => entry.expiresAt > cutoff && !removed?.equals(entry.movieId));
        if (put) {
          const [entry] = put.in.$cond[2].$concatArrays[1];
          if (!entries.some(item => item.movieId.equals(entry.movieId))) entries.push(entry);
        }
        profile.movieDismissals = entries;
        delete profile[update[1].$unset];
      }
    };
    assert.equal(name, config.moviesCollection);
    return {
      async findOne({ _id }) { return movies.find(movie => movie._id.equals(_id)); },
      find({ _id }) { return { toArray: async () => movies.filter(movie => _id.$in.some(id => id.equals(movie._id))) }; },
      aggregate(pipeline) {
        const [first] = pipeline;
        const searches = first.$rankFusion
          ? Object.values(first.$rankFusion.input.pipelines).map(([stage]) => stage.$vectorSearch)
          : [first.$vectorSearch];
        const results = new Map();
        for (const search of searches) {
          assert.ok(search.filter._id.$nin.every(id => id instanceof ObjectId));
          for (const movie of movies.filter(movie => (
            !search.filter._id.$nin.some(id => movie._id.equals(id)) &&
            (!search.filter.type || movie.type === search.filter.type)
          )).slice(0, search.limit)) {
            results.set(String(movie._id), movie);
          }
        }
        return { toArray: async () => [...results.values()] };
      }
    };
  }
});
