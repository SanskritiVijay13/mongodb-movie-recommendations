---
name: verify-recommendation-unviewed
description: Formally check that movie recommendations never pick a title the customer has already viewed (getRecommendation cache and rerank selection). Use when changing recommendation filtering, mostSimilar caching, or viewedMovies membership checks.
---

# Verify: recommendation ∉ viewed movies

**Property (one sentence):** If `getRecommendation` returns a movie, that movie’s id must not already appear in the customer’s `viewedMovies`.

**Harm (one sentence):** A broken check can recommend a film the customer already watched.

## When this applies

A change touches this skill’s coverage if it edits any of:

- `src/endpoints/getRecommendation.js` (especially `viewedMovieIds.includes`, `mostSimilar`, rerank loop)
- `src/endpoints/postViewing.js` (shape of `viewedMovies` / `movieId`)
- `src/config.js` `cacheSimilarMovies` behavior that feeds those paths

## Tool and why

Exhaustive enumeration in Node (`model/check.mjs`), not TLC. The risky step is a few lines of membership against opaque MongoDB `ObjectId` values; a tiny id universe can cover every viewed subset and candidate order without installing a model checker. TLA+ would not see the `Array#includes` / `ObjectId` identity bug that Node actually runs.

## How to run

From the repo root:

```bash
node .cursor/skills/verify-recommendation-unviewed/model/check.mjs
```

- Default `--mode=code` mirrors `viewedMovieIds.includes(...)` as written in `getRecommendation.js`.
- `--mode=fixed` uses value equality (`.equals` / same hex) — the membership the property needs.
- `--expect-fail` inverts the exit code (used when proving the skill catches a break).

Exit `0` = no counterexample under that mode. Exit `1` = property broken; read the JSON `counterexamples`.

When a TLA+/statechart model is added later, read every invariant violation with pstack `/statechart`. This check is the JS enumerator above; do not copy `/statechart` CLI flags here.

## Coverage record

| Check | Code |
|---|---|
| Cache hit pick | `getRecommendation.js` — `favouriteMovie.mostSimilar.ids.find(id => !viewedMovieIds.includes(id))` |
| Post-rerank pick | `getRecommendation.js` — loop over `topRecommendations` with `!viewedMovieIds.includes(rec._id)` |

**Sync commit:** `b118889fa29ec95d0936c26a0cc03176a199823f`  
Move this forward only after you confirm the model still describes those lines at the new commit.

## Bounds and assumptions

- Universe of four abstract movie ids; all viewed subsets; all non-empty cache lists; all rerank permutations.
- Does **not** verify Voyage, Atlas `$vectorSearch`, HTTP, or upsert races in `postViewing`.
- `--mode=code` uses reference equality (`includes`), matching Node `ObjectId` behavior (`a.equals(b)` can be true while `[a].includes(b)` is false).

## Tell a real bug from a modeling error

- Real bug: counterexample under `--mode=code` where `recommended` hex is listed in `viewed`, and the cited path matches the live `includes` call.
- Modeling error: failure only after you changed `model/selectRecommendation.mjs` away from the file lines above, or id universe no longer matches how `movieId` is stored.

## Known finding (current code, do not “fix” by weakening the check)

As of sync commit `b118889fa29ec95d0936c26a0cc03176a199823f`, `--mode=code` **fails** (~632 counterexamples in the four-id universe). Shortest story: viewed set and `mostSimilar.ids` hold different `ObjectId` instances for the same movie; `includes` uses `===`, so a viewed film is still eligible and can be returned.

Confirm in Node: two `ObjectId` values with the same hex satisfy `.equals` but `[a].includes(b)` is `false`.

## Intended fix (do not apply unless asked)

Replace `viewedMovieIds.includes(id)` with value equality, e.g. `viewedMovieIds.some(v => v.equals(id))` or compare `toString()` / hex on both sides. Re-run `--mode=code` after the product change (or keep `--mode=fixed` green meanwhile).

## After intentional behavior changes

Update the model and this skill, re-run both modes, then advance **Sync commit**. For drift after unverified edits, use `/maintain-formal-verification-skill`.
