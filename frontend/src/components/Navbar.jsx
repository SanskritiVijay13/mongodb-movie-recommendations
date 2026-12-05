function Navbar({
  customerId,
  onCustomerIdChange,
  searchQuery,
  onSearchQueryChange,
  onSearchSubmit,
  developerMode,
  onDeveloperModeChange,
  onGoHome,
  view,
}) {
  return (
    <header className="mflix-nav">
      <div className="mflix-nav-inner">
        <button type="button" className="mflix-brand" onClick={onGoHome}>
          MFLIX
        </button>

        <nav className="mflix-nav-links" aria-label="Primary">
          <button
            type="button"
            className={view === 'home' ? 'active' : ''}
            onClick={onGoHome}
          >
            Home
          </button>
        </nav>

        <form
          className="mflix-search"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
        >
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search by plot or title…"
            aria-label="Semantic movie search"
          />
          <button type="submit">Search</button>
        </form>

        <div className="mflix-nav-controls">
          <label className="mflix-dev-toggle">
            <input
              type="checkbox"
              checked={developerMode}
              onChange={(e) => onDeveloperModeChange(e.target.checked)}
            />
            <span>Developer Mode</span>
          </label>

          <label className="mflix-customer">
            <span>Profile</span>
            <input
              type="text"
              value={customerId}
              onChange={(e) => onCustomerIdChange(e.target.value)}
              placeholder="customer1"
              aria-label="Customer ID"
            />
          </label>
        </div>
      </div>
    </header>
  );
}

export default Navbar;
