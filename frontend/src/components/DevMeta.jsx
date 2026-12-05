/**
 * Renders only provided technical fields. Omits missing values.
 * Never invents scores, models, or agent/memory data.
 */
function DevMeta({ title = 'Developer details', entries = [], className = '' }) {
  const visible = entries.filter(
    ([, value]) => value !== undefined && value !== null && value !== ''
  );

  if (visible.length === 0) {
    return null;
  }

  return (
    <div className={`dev-meta ${className}`.trim()}>
      <h4 className="dev-meta-title">{title}</h4>
      <dl className="dev-meta-grid">
        {visible.map(([label, value]) => (
          <div key={label} className="dev-meta-row">
            <dt>{label}</dt>
            <dd>{formatValue(value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function formatValue(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(4);
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

export default DevMeta;
