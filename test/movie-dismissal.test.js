import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';

const port = process.env.FIXTURE_PORT || 13881;
const base = `http://127.0.0.1:${port}`;
const movieId = n => n.toString(16).padStart(24, '0');

test('both homepage HTTP routes refill before retrieval limits and undo for one profile', { timeout: 15000 }, async t => {
  const server = spawn(process.execPath, ['--import', './test/fixtures/recommendation-services.js', 'src/index.js']);
  const closed = once(server, 'close');
  t.after(async () => { server.kill(); await closed; });
  let log = '';
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.on('exit', () => reject(new Error(log)));
    server.stdout.on('data', chunk => {
      log += chunk;
      if (log.includes(`App listening at ${base}`)) resolve();
    });
    server.stderr.on('data', chunk => { log += chunk; });
  });

  const json = (method, body) => ({
    method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }
  });
  const mutation = (method, movieId, secret = 'fixture') =>
    fetch(`${base}/movie-dismissal?secret=${secret}`, json(method, { customerId: 'customer1', movieId }));

  async function assertRows(customerId, firstMovie, count) {
    const responses = await Promise.all([
      fetch(`${base}/because-you-watched?secret=fixture`, json('POST', { customerId })),
      fetch(`${base}/personalized-recommendations?secret=fixture&customerId=${customerId}`)
    ]);
    for (const response of responses) {
      assert.equal(response.status, 200, response.url);
      const body = await response.json();
      assert.deepEqual(body.recommendations.map(movie => movie._id),
        Array.from({ length: count }, (_, i) => movieId(firstMovie + i)), response.url);
    }
  }

  assert.equal((await mutation('PUT', movieId(1), 'wrong')).status, 403);
  assert.equal((await mutation('PUT', 'invalid')).status, 400);
  await assertRows('customer1', 1, 10);
  for (let i = 1; i <= 47; i++) assert.equal((await mutation('PUT', movieId(i))).status, 204);
  assert.equal((await mutation('PUT', movieId(47))).status, 204);
  await assertRows('customer1', 48, 10);
  await assertRows('customer2', 1, 10);
  for (let i = 1; i <= 47; i++) assert.equal((await mutation('DELETE', movieId(i))).status, 204);
  assert.equal((await mutation('DELETE', movieId(47))).status, 204);
  await assertRows('customer1', 1, 10);
});
