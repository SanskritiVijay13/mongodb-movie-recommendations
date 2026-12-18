import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';

const movies = Array.from({ length: 11 }, (_, i) => ({ _id: String(i), title: `Movie ${i + 1}` }));
let dismissed;
let mutations;

beforeEach(() => {
  dismissed = new Map();
  mutations = [];
  vi.stubGlobal('fetch', vi.fn((input, options) => {
    const url = new URL(input, 'http://localhost');
    const body = options?.body ? JSON.parse(options.body) : null;
    const profile = body?.customerId ?? url.searchParams.get('customerId');
    if (url.pathname === '/api/movie-dismissal') {
      return new Promise(resolve => mutations.push(() => {
        dismissed.set(profile, options.method === 'PUT' ? body.movieId : undefined);
        resolve(new Response(null, { status: 204 }));
      }));
    }
    return Promise.resolve(Response.json({
      recommendations: movies.filter(movie => movie._id !== dismissed.get(profile)).slice(0, 10),
    }));
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const switchProfile = customerId => fireEvent.change(screen.getByLabelText('Customer ID'), { target: { value: customerId } });
const undo = () => screen.queryByRole('button', { name: 'Undo Movie 1' });
const completeMutation = () => act(async () => mutations.shift()());
const dismiss = row => fireEvent.click(screen.getAllByRole('button', { name: 'Not Interested in Movie 1' })[row]);

async function expectRows(first) {
  await waitFor(() => {
    const rows = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.closest('section'));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const controls = within(row).getAllByRole('button', { name: /^Not Interested in/ });
      expect(controls).toHaveLength(10);
      expect(controls[0].getAttribute('aria-label')).toBe(`Not Interested in Movie ${first}`);
    }
  });
}

test('completed dismissal keeps Undo only for its profile after switching away and back', async () => {
  render(<App />);
  await expectRows(1);
  dismiss(0);
  await completeMutation();
  await expectRows(2);
  expect(undo()).not.toBeNull();
  switchProfile('customer2');
  await expectRows(1);
  expect(undo()).toBeNull();
  switchProfile('customer1');
  await expectRows(2);
  fireEvent.click(undo());
  await completeMutation();
  await expectRows(1);
  expect(undo()).toBeNull();
});

test('a dismissal finishing after the profile remount refreshes both rows', async () => {
  render(<App />);
  await expectRows(1);
  dismiss(1);
  switchProfile('customer2');
  await expectRows(1);
  expect(undo()).toBeNull();
  switchProfile('customer1');
  await expectRows(1);
  expect(screen.getAllByRole('button', { name: 'Not Interested in Movie 1' }).every(button => button.disabled)).toBe(true);
  await completeMutation();
  await expectRows(2);
  expect(undo()).not.toBeNull();
});

test('an undo finishing while another profile is active updates only its original profile', async () => {
  render(<App />);
  await expectRows(1);
  dismiss(0);
  await completeMutation();
  await expectRows(2);
  fireEvent.click(undo());
  switchProfile('customer2');
  await expectRows(1);
  const requests = fetch.mock.calls.length;
  await completeMutation();
  expect(fetch.mock.calls).toHaveLength(requests);
  switchProfile('customer1');
  await expectRows(1);
  expect(undo()).toBeNull();
});

test('fresh results after external undo show the restored movie in both full rows', async () => {
  render(<App />);
  await expectRows(1);
  dismiss(0);
  await completeMutation();
  await expectRows(2);
  expect(undo()).not.toBeNull();
  dismissed.delete('customer1');
  fireEvent.click(screen.getAllByRole('button', { name: 'Movie 2' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Record viewing' }));
  fireEvent.click(screen.getByRole('button', { name: 'Record Viewing' }));
  await expectRows(1);
  expect(undo()).toBeNull();
});
