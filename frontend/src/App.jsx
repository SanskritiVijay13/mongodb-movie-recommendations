import { useCallback, useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import HomePage from './components/HomePage';
import SearchPage from './components/SearchPage';
import MovieDetailsModal from './components/MovieDetailsModal';
import ViewingRecorder from './components/ViewingRecorder';
import { timedFetch } from './hooks/useTimedFetch';
import './App.css';

const API_SECRET = import.meta.env.VITE_SECRET || 'secret123';

function App() {
  const [customerId, setCustomerId] = useState('customer1');
  const [developerMode, setDeveloperMode] = useState(() => {
    try {
      return localStorage.getItem('mflix-developer-mode') === '1';
    } catch {
      return false;
    }
  });
  const [view, setView] = useState('home');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [detailsMovie, setDetailsMovie] = useState(null);
  const [recordingMovie, setRecordingMovie] = useState(null);
  const [homeRefreshKey, setHomeRefreshKey] = useState(0);
  const [feedbackByProfile, setFeedbackByProfile] = useState(() => new Map());

  async function updateDismissal(movie, dismiss) {
    const profile = customerId;
    function updateFeedback(update) {
      setFeedbackByProfile(prev => {
        const next = new Map(prev);
        next.set(profile, update(prev.get(profile) ?? { dismissed: [], revision: 0 }));
        return next;
      });
    }

    updateFeedback(prev => ({ ...prev, pending: true, error: null }));
    try {
      const { response, body } = await timedFetch(
        `/api/movie-dismissal?secret=${encodeURIComponent(API_SECRET)}`,
        {
          method: dismiss ? 'PUT' : 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ customerId: profile, movieId: movie._id }),
        }
      );
      if (!response.ok) throw new Error(body?.message || 'Could not update feedback.');
      updateFeedback(prev => {
        const dismissed = prev.dismissed.filter(item => item._id !== movie._id);
        return {
          dismissed: dismiss ? [...dismissed, movie] : dismissed,
          revision: prev.revision + 1,
          pending: false,
        };
      });
    } catch (error) {
      updateFeedback(prev => ({ ...prev, pending: false, error: error.message }));
    }
  }

  useEffect(() => {
    try {
      localStorage.setItem('mflix-developer-mode', developerMode ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [developerMode]);

  const handleSearchSubmit = useCallback(() => {
    const q = searchInput.trim();
    if (!q) return;
    setActiveQuery(q);
    setView('search');
  }, [searchInput]);

  const handleGoHome = useCallback(() => {
    setView('home');
    setActiveQuery('');
  }, []);

  const handleOpenMovie = useCallback((movie) => {
    setDetailsMovie(movie);
  }, []);

  const handleRecordFromDetails = useCallback((movie) => {
    setDetailsMovie(null);
    setRecordingMovie(movie);
  }, []);

  const handleViewingRecorded = useCallback(() => {
    setRecordingMovie(null);
    setHomeRefreshKey((k) => k + 1);
  }, []);

  return (
    <div className={`mflix-app ${developerMode ? 'dev-on' : ''}`}>
      <Navbar
        customerId={customerId}
        onCustomerIdChange={setCustomerId}
        searchQuery={searchInput}
        onSearchQueryChange={setSearchInput}
        onSearchSubmit={handleSearchSubmit}
        developerMode={developerMode}
        onDeveloperModeChange={setDeveloperMode}
        onGoHome={handleGoHome}
        view={view}
      />

      <main className="mflix-main">
        {view === 'home' && (
          <HomePage
            key={customerId}
            apiSecret={API_SECRET}
            customerId={customerId}
            developerMode={developerMode}
            onOpenMovie={handleOpenMovie}
            refreshKey={homeRefreshKey}
            feedback={feedbackByProfile.get(customerId) ?? {}}
            updateDismissal={updateDismissal}
          />
        )}
        {view === 'search' && (
          <SearchPage
            apiSecret={API_SECRET}
            query={activeQuery}
            developerMode={developerMode}
            onOpenMovie={handleOpenMovie}
          />
        )}
      </main>

      {detailsMovie && (
        <MovieDetailsModal
          movie={detailsMovie}
          developerMode={developerMode}
          onClose={() => setDetailsMovie(null)}
          onRecordViewing={handleRecordFromDetails}
        />
      )}

      {recordingMovie && (
        <ViewingRecorder
          apiSecret={API_SECRET}
          customerId={customerId}
          movie={recordingMovie}
          onClose={() => setRecordingMovie(null)}
          onRecorded={handleViewingRecorded}
        />
      )}
    </div>
  );
}

export default App;
