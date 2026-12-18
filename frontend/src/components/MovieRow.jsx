import PosterCard from './PosterCard';
import DevMeta from './DevMeta';

function MovieRow({
  title,
  subtitle,
  movies = [],
  loading,
  error,
  emptyMessage,
  onOpenMovie,
  onDismiss,
  feedbackPending,
  developerMode,
  devEntries = [],
}) {
  return (
    <section className="movie-row">
      <div className="movie-row-header">
        <div>
          <h2 className="movie-row-title">{title}</h2>
          {subtitle && <p className="movie-row-subtitle">{subtitle}</p>}
        </div>
      </div>

      {loading && <p className="row-status">Loading…</p>}
      {!loading && error && <p className="row-status error">{error}</p>}
      {!loading && !error && movies.length === 0 && (
        <p className="row-status">{emptyMessage || 'Nothing to show yet.'}</p>
      )}

      {!loading && !error && movies.length > 0 && (
        <div className="movie-row-track">
          {movies.map((movie) => (
            onDismiss && movie._id ? (
              <div className="dismissible-poster" key={movie._id}>
                <PosterCard movie={movie} onOpen={onOpenMovie} developerMode={developerMode} />
                <button
                  className="dismissal-action"
                  type="button"
                  aria-label={`Not Interested in ${movie.title}`}
                  disabled={feedbackPending}
                  onClick={() => onDismiss(movie)}
                >
                  Not Interested
                </button>
              </div>
            ) : (
              <PosterCard
                key={movie._id || movie.title}
                movie={movie}
                onOpen={onOpenMovie}
                developerMode={developerMode}
              />
            )
          ))}
        </div>
      )}

      {developerMode && <DevMeta entries={devEntries} />}
    </section>
  );
}

export default MovieRow;
