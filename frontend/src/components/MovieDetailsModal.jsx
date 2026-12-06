import DevMeta from './DevMeta';

function MovieDetailsModal({ movie, developerMode, onClose, onRecordViewing }) {
  if (!movie) return null;

  const hasPoster = Boolean(movie.poster);

  const rankingEntries = [
    ['Vector score', movie.vectorScore],
    ['Vector position', movie.vectorPosition],
    ['Rerank score', movie.rerankScore],
    ['Rerank position', movie.rerankPosition],
    ['Rank change', movie.rankChange],
    ['Fusion position', movie.fusionPosition],
    ['Fused score', movie.fusedScore],
    ['Fusion score details', movie.scoreDetails],
    ['Recommendation position', movie.recommendationPosition],
  ];

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div
        className="details-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="details-title"
      >
        <button type="button" className="details-close" onClick={onClose} aria-label="Close">
          ×
        </button>

        <div className="details-layout">
          <div className={`details-poster ${hasPoster ? '' : 'fallback'}`}>
            {hasPoster ? (
              <img src={movie.poster} alt="" />
            ) : (
              <span>{movie.title}</span>
            )}
          </div>

          <div className="details-body">
            <h2 id="details-title">
              {movie.title}{' '}
              {movie.year != null && <span className="year">({movie.year})</span>}
            </h2>

            {movie.type && <p className="details-type">{movie.type}</p>}

            {movie.genres?.length > 0 && (
              <div className="genre-chips">
                {movie.genres.map((g) => (
                  <span key={g} className="genre-chip">
                    {g}
                  </span>
                ))}
              </div>
            )}

            {movie.fullplot && <p className="details-plot">{movie.fullplot}</p>}

            <dl className="details-meta">
              {movie.directors?.length > 0 && (
                <>
                  <dt>Director</dt>
                  <dd>{movie.directors.join(', ')}</dd>
                </>
              )}
              {movie.cast?.length > 0 && (
                <>
                  <dt>Cast</dt>
                  <dd>{movie.cast.slice(0, 6).join(', ')}</dd>
                </>
              )}
              {movie.languages?.length > 0 && (
                <>
                  <dt>Languages</dt>
                  <dd>{movie.languages.join(', ')}</dd>
                </>
              )}
            </dl>

            <div className="details-actions">
              <button type="button" className="primary-btn" onClick={() => onRecordViewing(movie)}>
                Record viewing
              </button>
            </div>

            {developerMode && <DevMeta title="Ranking signals" entries={rankingEntries} />}
          </div>
        </div>
      </div>
    </div>
  );
}

export default MovieDetailsModal;
