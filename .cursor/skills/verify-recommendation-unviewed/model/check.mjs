#!/usr/bin/env node
/**
 * Exhaustive check: a returned recommendation must not already be viewed
 * (same movie id value). Enumerates small id sets and both selection paths.
 *
 * Exit 0 = property holds for the model under test.
 * Exit 1 = counterexample (printed in code terms).
 * Exit 2 = usage / internal error.
 *
 * Flags:
 *   --mode=code     use Array#includes as in getRecommendation.js (default)
 *   --mode=fixed    use .equals() membership (what the property needs)
 *   --expect-fail   invert exit code (for proving the skill catches a break)
 */

import {
  oid,
  pickFromCache,
  pickFromRerank,
  isAlreadyViewed,
} from './selectRecommendation.mjs';

const args = process.argv.slice(2);
const mode = (args.find((a) => a.startsWith('--mode=')) || '--mode=code').slice(7);
const expectFail = args.includes('--expect-fail');

const HEXES = ['m1', 'm2', 'm3', 'm4'];

function subsets(items) {
  const out = [[]];
  for (const item of items) {
    const grow = out.map((s) => [...s, item]);
    out.push(...grow);
  }
  return out;
}

function permutations(items) {
  if (items.length <= 1) return [items];
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const p of permutations(rest)) out.push([items[i], ...p]);
  }
  return out;
}

function viewedBag(viewed, modeName) {
  if (modeName === 'fixed') {
    return (id) => !viewed.some((v) => v.equals(id));
  }
  return (id) => !viewed.includes(id);
}

function pickCache(cachedIds, viewed, modeName) {
  if (modeName === 'fixed') {
    return cachedIds.find((id) => viewed.some((v) => v.equals(id)) === false) ?? null;
  }
  return pickFromCache(cachedIds, viewed);
}

function pickRerank(recs, viewed, modeName) {
  if (modeName === 'fixed') {
    for (const rec of recs) {
      if (!viewed.some((v) => v.equals(rec._id))) return rec._id;
    }
    return null;
  }
  return pickFromRerank(recs, viewed);
}

const pool = HEXES.map(oid);
const counterexamples = [];

for (const viewedHexes of subsets(HEXES)) {
  // Fresh ObjectId-like instances for the viewed set (as aggregation would return)
  const viewed = viewedHexes.map(oid);

  for (const cachedHexes of subsets(HEXES)) {
    if (cachedHexes.length === 0) continue;
    // Cache ids are separate object instances loaded from the movie document
    const cachedIds = cachedHexes.map(oid);
    const picked = pickCache(cachedIds, viewed, mode);
    if (picked && isAlreadyViewed(picked, viewed)) {
      counterexamples.push({
        path: 'cache hit (getRecommendation.js mostSimilar.ids.find + includes)',
        viewed: viewedHexes,
        cached: cachedHexes,
        recommended: picked.hex,
        why: 'recommended movie id value is in the customer viewedMovies set',
      });
    }
  }

  for (const recHexes of subsets(HEXES)) {
    if (recHexes.length === 0) continue;
    for (const order of permutations(recHexes)) {
      const recs = order.map((h) => ({ _id: oid(h) }));
      const picked = pickRerank(recs, viewed, mode);
      if (picked && isAlreadyViewed(picked, viewed)) {
        counterexamples.push({
          path: 'post-rerank loop (getRecommendation.js topRecommendations + includes)',
          viewed: viewedHexes,
          rerankOrder: order,
          recommended: picked.hex,
          why: 'recommended movie id value is in the customer viewedMovies set',
        });
      }
    }
  }
}

// Deduplicate by JSON
const seen = new Set();
const unique = [];
for (const c of counterexamples) {
  const key = JSON.stringify(c);
  if (seen.has(key)) continue;
  seen.add(key);
  unique.push(c);
}

const failed = unique.length > 0;
const report = {
  property: 'A recommendation must not be a movie the customer has already viewed (id value).',
  harm: 'The UI can tell a user to watch a film already in their history.',
  mode,
  covered: [
    'src/endpoints/getRecommendation.js cache branch: mostSimilar.ids.find + viewedMovieIds.includes',
    'src/endpoints/getRecommendation.js miss branch: topRecommendations loop + viewedMovieIds.includes',
  ],
  bounds: `Exhaustive over movie id set {${HEXES.join(', ')}} — all viewed subsets, all non-empty cache lists, all non-empty rerank orders.`,
  assumptions: [
    'Selection membership matches the JavaScript shown in getRecommendation.js for --mode=code.',
    'Id value equality is ObjectId.equals / same hex, which is what users mean by “already viewed”.',
    'Does not model Voyage, Atlas, or HTTP — only the pick-from-candidates step.',
  ],
  counterexampleCount: unique.length,
  counterexamples: unique.slice(0, 5),
};

console.log(JSON.stringify(report, null, 2));

const exitOk = expectFail ? failed : !failed;
process.exit(exitOk ? 0 : 1);
