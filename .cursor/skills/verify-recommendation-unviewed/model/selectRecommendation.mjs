/**
 * Pure model of recommendation selection in src/endpoints/getRecommendation.js
 * (cache hit path ~L105–111 and post-rerank path ~L224–228).
 *
 * Ids are opaque objects with a .hex field. Membership uses Array#includes
 * (SameValueZero / ===), matching the live Node code that compares ObjectIds.
 */

export function oid(hex) {
  return { hex, equals(other) {
    return other && other.hex === this.hex;
  } };
}

/** Mirrors: favouriteMovie.mostSimilar.ids.find(id => !viewedMovieIds.includes(id)) */
export function pickFromCache(cachedIds, viewedMovieIds) {
  return cachedIds.find((id) => !viewedMovieIds.includes(id)) ?? null;
}

/** Mirrors: for (const rec of topRecommendations) if (!viewedMovieIds.includes(rec._id)) */
export function pickFromRerank(topRecommendations, viewedMovieIds) {
  for (const rec of topRecommendations) {
    if (!viewedMovieIds.includes(rec._id)) return rec._id;
  }
  return null;
}

/** Intended domain property: equal by movie id value, not object identity. */
export function isAlreadyViewed(candidate, viewedMovieIds) {
  if (!candidate) return false;
  return viewedMovieIds.some((v) => v.equals(candidate));
}
