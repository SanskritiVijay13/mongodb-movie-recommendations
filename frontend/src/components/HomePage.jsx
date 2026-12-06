import { useCallback, useEffect, useState } from 'react';
import MovieRow from './MovieRow';
import { timedFetch } from '../hooks/useTimedFetch';

function HomePage({ apiSecret, customerId, developerMode, onOpenMovie, refreshKey }) {
  const [byw, setByw] = useState({
    loading: false,
    error: null,
    seed: null,
    movies: [],
    model: null,
    latencyMs: null,
  });
  const [love, setLove] = useState({
    loading: false,
    error: null,
    seeds: [],
    model: null,
    movies: [],
    latencyMs: null,
  });

  const loadBecauseYouWatched = useCallback(async () => {
    if (!customerId) {
      setByw({
        loading: false,
        error: null,
        seed: null,
        movies: [],
        model: null,
        latencyMs: null,
        empty: 'Enter a profile ID to load Because you watched.',
      });
      return;
    }

    setByw((prev) => ({ ...prev, loading: true, error: null, empty: null }));
    try {
      const { response, body, latencyMs } = await timedFetch(
        `/api/because-you-watched?secret=${encodeURIComponent(apiSecret)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ customerId }),
        }
      );

      if (!response.ok) {
        setByw({
          loading: false,
          error: null,
          seed: null,
          movies: [],
          model: null,
          latencyMs,
          empty:
            body?.message ||
            body?.error ||
            'Record some viewings to unlock this row.',
        });
        return;
      }

      setByw({
        loading: false,
        error: null,
        seed: body.becauseYouWatched || null,
        movies: body.recommendations || [],
        model: body.recommendationModel || null,
        latencyMs,
        empty:
          !(body.recommendations || []).length
            ? 'No recommendations right now.'
            : null,
      });
    } catch (err) {
      setByw({
        loading: false,
        error: err.message,
        seed: null,
        movies: [],
        model: null,
        latencyMs: null,
      });
    }
  }, [apiSecret, customerId]);

  const loadLoveThese = useCallback(async (signal) => {
    if (!customerId) {
      setLove({
        loading: false,
        error: null,
        seeds: [],
        model: null,
        movies: [],
        latencyMs: null,
        empty: 'Enter a profile ID to load recommendations.',
      });
      return;
    }

    setLove({ loading: true, error: null, empty: null, seeds: [], model: null, movies: [], latencyMs: null });
    try {
      const { response, body, latencyMs } = await timedFetch(
        `/api/personalized-recommendations?customerId=${encodeURIComponent(customerId)}&secret=${encodeURIComponent(apiSecret)}`,
        { signal }
      );

      if (signal.aborted) return;
      if (!response.ok) {
        setLove({
          loading: false,
          error: response.status === 404 ? null : body?.message || 'Could not load recommendations.',
          seeds: [],
          model: null,
          movies: [],
          latencyMs,
          empty: response.status === 404 ? body?.message || 'Record some viewings to unlock this row.' : null,
        });
        return;
      }

      const movies = body.recommendations || [];
      setLove({
        loading: false,
        error: null,
        seeds: body.seeds || [],
        model: body.recommendationModel || null,
        movies,
        latencyMs,
        empty: movies.length ? null : 'No recommendation available.',
      });
    } catch (err) {
      if (signal.aborted) return;
      setLove({
        loading: false,
        error: err.message,
        seeds: [],
        model: null,
        movies: [],
        latencyMs: null,
      });
    }
  }, [apiSecret, customerId]);

  useEffect(() => {
    loadBecauseYouWatched();
  }, [loadBecauseYouWatched, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadLoveThese(controller.signal);
    return () => controller.abort();
  }, [loadLoveThese, refreshKey]);

  const bywTitle = byw.seed?.title
    ? `Because you watched ${byw.seed.title}`
    : 'Because you watched';

  const loveSubtitle = love.seeds.length
    ? `Based on: ${love.seeds.map(seed => seed.title).join(', ')}`
    : undefined;

  const bywDev = [];
  if (byw.latencyMs != null) bywDev.push(['Client latency (ms)', byw.latencyMs]);
  if (byw.model?.embedding) bywDev.push(['Embedding model', byw.model.embedding]);
  if (byw.model?.reranker) bywDev.push(['Reranker', byw.model.reranker]);
  if (byw.model?.retrieval) bywDev.push(['Retrieval', byw.model.retrieval]);
  if (byw.model?.candidateCounts) {
    bywDev.push(['Candidates (vector)', byw.model.candidateCounts.vector]);
    bywDev.push(['Eligible after exclusion', byw.model.candidateCounts.eligible]);
    bywDev.push(['Sent to Voyage', byw.model.candidateCounts.sentToVoyage]);
    bywDev.push(['Returned', byw.model.candidateCounts.returned]);
    if (
      byw.model.candidateCounts.vector != null &&
      byw.model.candidateCounts.eligible != null
    ) {
      bywDev.push([
        'Excluded / dropped before Voyage',
        byw.model.candidateCounts.vector - byw.model.candidateCounts.eligible,
      ]);
    }
  }

  const loveDev = [];
  if (love.latencyMs != null) loveDev.push(['Client latency (ms)', love.latencyMs]);
  if (love.model) {
    loveDev.push(['Retrieval', love.model.retrieval], ['Embedding model', love.model.embedding]);
    loveDev.push(['Ranking pipeline', love.model.rankingPipeline]);
    loveDev.push(['Vector search', love.model.vectorSearch], ['Watched IDs in filter', love.model.watchedExcludedCount]);
  }
  love.seeds.forEach((seed, index) => {
    loveDev.push([`Seed ${index + 1}`, seed.title]);
    loveDev.push([`Seed ${index + 1} preference score`, seed.preferenceScore]);
    loveDev.push([`Seed ${index + 1} weight`, seed.weight]);
  });

  return (
    <div className="home-page">
      <div className="home-hero">
        <p className="home-eyebrow">MongoDB sample_mflix</p>
        <h1>Discover your next watch</h1>
        <p className="home-lede">
          Semantic search and personalised rows powered by Atlas Vector Search and Voyage AI.
        </p>
      </div>

      <MovieRow
        title={bywTitle}
        movies={byw.movies}
        loading={byw.loading}
        error={byw.error}
        emptyMessage={byw.empty}
        onOpenMovie={onOpenMovie}
        developerMode={developerMode}
        devEntries={bywDev}
      />

      <MovieRow
        title="We think you'll love these"
        subtitle={loveSubtitle}
        movies={love.movies}
        loading={love.loading}
        error={love.error}
        emptyMessage={love.empty}
        onOpenMovie={onOpenMovie}
        developerMode={developerMode}
        devEntries={loveDev}
      />
    </div>
  );
}

export default HomePage;
