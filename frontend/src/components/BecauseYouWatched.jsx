import { useCallback, useEffect, useState } from 'react';

function BecauseYouWatched({ apiSecret, customerId, onMovieSelect }) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [emptyMessage, setEmptyMessage] = useState(null);

  const loadRow = useCallback(async () => {
    if (!customerId) {
      setData(null);
      setError(null);
      setEmptyMessage('Enter a customer ID to see Because you watched recommendations.');
      return;
    }

    setLoading(true);
    setError(null);
    setEmptyMessage(null);
    setData(null);

    try {
      const response = await fetch(
        `/api/because-you-watched?secret=${encodeURIComponent(apiSecret)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ customerId }),
        }
      );

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 404) {
          setEmptyMessage(
            payload.message ||
              payload.error ||
              'Record some viewings to unlock Because you watched'
          );
          return;
        }

        throw new Error(
          payload.message ||
            payload.error ||
            response.statusText
        );
      }

      setData(payload);

      if (!payload.recommendations?.length) {
        setEmptyMessage('No recommendations right now');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [apiSecret, customerId]);

  useEffect(() => {
    loadRow();
  }, [loadRow]);

  const seedTitle = data?.becauseYouWatched?.title;

  return (
    <section className="because-you-watched">
      <div className="because-you-watched-header">
        <h2>
          {seedTitle
            ? `Because you watched ${seedTitle}`
            : 'Because you watched'}
        </h2>
        <button
          type="button"
          className="because-you-watched-refresh"
          onClick={loadRow}
          disabled={loading || !customerId}
        >
          {loading ? 'Loading...' : 'Refresh'}
        </button>
      </div>

      {error && <div className="error">Error: {error}</div>}

      {!error && emptyMessage && !data?.recommendations?.length && (
        <p className="because-you-watched-empty">{emptyMessage}</p>
      )}

      {data?.recommendations?.length > 0 && (
        <div className="because-you-watched-row">
          {data.recommendations.map((movie) => (
            <article key={movie._id} className="because-you-watched-card">
              {movie.poster ? (
                <div className="because-you-watched-poster">
                  <img src={movie.poster} alt={movie.title} />
                </div>
              ) : (
                <div className="because-you-watched-poster placeholder">
                  No poster
                </div>
              )}
              <div className="because-you-watched-card-body">
                <h3>{movie.title}</h3>
                {movie.year && <span className="year">({movie.year})</span>}
                <button
                  type="button"
                  className="record-viewing-btn"
                  onClick={() => onMovieSelect(movie)}
                >
                  Record Viewing
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default BecauseYouWatched;
