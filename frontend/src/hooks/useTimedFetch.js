/**
 * Fetch wrapper that records client-side round-trip latency in ms.
 * Does not invent server-side timing.
 */
export async function timedFetch(url, options) {
  const started = performance.now();
  const response = await fetch(url, options);
  const latencyMs = Math.round(performance.now() - started);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { response, body, latencyMs };
}
