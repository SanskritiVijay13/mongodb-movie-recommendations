function PosterCard({ movie, onOpen, developerMode }) {
  const hasPoster = Boolean(movie?.poster);

  return (
    <button
      type="button"
      className="poster-card"
      onClick={() => onOpen(movie)}
      aria-label={movie?.title || 'Movie'}
    >
      <div className={`poster-card-art ${hasPoster ? '' : 'fallback'}`}>
        {hasPoster ? (
          <img
            src={movie.poster}
            alt=""
            loading="lazy"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
              e.currentTarget.parentElement?.classList.add('fallback');
            }}
          />
        ) : null}
        {!hasPoster && (
          <span className="poster-fallback-title">{movie?.title || 'No poster'}</span>
        )}
        {developerMode && (movie?.rerankScore != null || movie?.vectorScore != null || movie?.fusedScore != null) && (
          <span className="poster-dev-badge">
            {movie.rerankScore != null
              ? `R ${Number(movie.rerankScore).toFixed(3)}`
              : movie.vectorScore != null
                ? `V ${Number(movie.vectorScore).toFixed(3)}`
                : `F ${Number(movie.fusedScore).toFixed(3)}`}
          </span>
        )}
      </div>
      <div className="poster-card-meta">
        <span className="poster-card-title">{movie?.title}</span>
        {movie?.year != null && <span className="poster-card-year">{movie.year}</span>}
      </div>
    </button>
  );
}

export default PosterCard;
