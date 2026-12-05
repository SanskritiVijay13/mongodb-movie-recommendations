import { useEffect, useState } from 'react';
import PosterCard from './PosterCard';
import DevMeta from './DevMeta';
import { timedFetch } from '../hooks/useTimedFetch';

function SearchPage({ apiSecret, query, developerMode, onOpenMovie }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [results, setResults] = useState(null);
  const [latencyMs, setLatencyMs] = useState(null);

  useEffect(() => {
    if (!query?.trim()) {
      setResults(null);
      setError(null);
      setLatencyMs(null);
      return;
    }

    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { response, body, latencyMs: ms } = await timedFetch(
          `/api/find-by-plot?secret=${encodeURIComponent(apiSecret)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ plot: query }),
          }
        );

        if (cancelled) return;
        setLatencyMs(ms);

        if (!response.ok) {
          setResults(null);
          setError(body?.message || response.statusText);
          return;
        }

        setResults(body);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          setResults(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [apiSecret, query]);

  const matches = results?.allMatches || [];
  const top = results?.topMatch;

  const pageDev = [];
  if (latencyMs != null) pageDev.push(['Client latency (ms)', latencyMs]);
  if (results?.query) pageDev.push(['Query', results.query]);
  // Search response does not currently include embedding model name.

  return (
    <div className="search-page">
      <header className="search-page-header">
        <h1>Search results</h1>
        <p className="search-query-label">
          {query ? (
            <>
              For <em>“{query}”</em>
            </>
          ) : (
            'Enter a plot or title in the navigation search.'
          )}
        </p>
      </header>

      {loading && <p className="row-status">Searching…</p>}
      {error && <p className="row-status error">{error}</p>}

      {!loading && !error && query && matches.length === 0 && (
        <p className="row-status">No matches found.</p>
      )}

      {top && (
        <section className="search-top">
          <h2>Top match</h2>
          <div className="search-top-layout">
            <PosterCard movie={top} onOpen={onOpenMovie} developerMode={developerMode} />
            <div className="search-top-copy">
              <h3>
                {top.title}{' '}
                {top.year != null && <span className="year">({top.year})</span>}
              </h3>
              {top.genres?.length > 0 && (
                <div className="genre-chips">
                  {top.genres.map((g) => (
                    <span key={g} className="genre-chip">
                      {g}
                    </span>
                  ))}
                </div>
              )}
              {top.fullplot && <p className="plot-clamp">{top.fullplot}</p>}
              <button type="button" className="primary-btn" onClick={() => onOpenMovie(top)}>
                View details
              </button>
              {developerMode && (
                <DevMeta
                  title="Top match ranking"
                  entries={[
                    ['Fusion position', top.fusionPosition],
                    ['Rerank position', top.rerankPosition],
                    ['Rank change', top.rankChange],
                    ['Rerank score', top.rerankScore],
                    ['Vector score', top.vectorScore],
                  ]}
                />
              )}
            </div>
          </div>
        </section>
      )}

      {matches.length > 1 && (
        <section className="search-grid-section">
          <h2>All matches</h2>
          <div className="poster-grid">
            {matches.map((movie) => (
              <div key={movie._id} className="poster-grid-item">
                <PosterCard
                  movie={movie}
                  onOpen={onOpenMovie}
                  developerMode={developerMode}
                />
                {developerMode && (
                  <DevMeta
                    className="compact"
                    entries={[
                      ['Fusion #', movie.fusionPosition],
                      ['Rerank #', movie.rerankPosition],
                      ['Δ rank', movie.rankChange],
                      ['Rerank score', movie.rerankScore],
                    ]}
                  />
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {developerMode && <DevMeta title="Search request" entries={pageDev} />}
    </div>
  );
}

export default SearchPage;
