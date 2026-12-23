// Run from frontend with node tests/browser.mjs. Uses installed Chrome and only local fixtures.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

process.env.VITE_SUPABASE_URL = 'https://fixture.supabase.co';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_fixture';
process.env.VITE_API_URL = 'https://music.invalid';
const server = await createServer({ server: { host: '127.0.0.1', port: 5189, strictPort: true } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const tracks = ['First', 'Second'].map((title, i) => ({
    title, id: String(i).repeat(11), artist: 'Artist', duration: 180,
  }));
  let user;
  const preferences = {};
  const recommendationCalls = [];
  let concurrentEdit = false;
  const rows = { favorites: [], playlists: [], listens: [], track_notes: [], playback_queue: [] };
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === '127.0.0.1') return route.continue();
    const reply = json => route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } });
    if (url.hostname === 'music.invalid') {
      if (url.pathname.includes('/recommendations/')) recommendationCalls.push(url);
      if (url.pathname === '/api/categories') return reply({ categories: [] });
      const ids = url.searchParams.get('ids')?.split(',');
      return reply({ results: ids ? ids.map(id => tracks.find(t => t.id === id)) : tracks });
    }
    if (url.hostname !== 'fixture.supabase.co') return route.abort();
    const table = url.pathname.split('/').pop();
    const body = req.postDataJSON();
    if (table === 'token') {
      const { email } = body;
      user = { email, id: email.split('@')[0], role: 'authenticated' };
      return reply({ user, access_token: 'fixture', refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer' });
    }
    if (table === 'logout') return reply({});
    if (table === 'user') return reply(user);
    if (table === 'profiles') {
      if (req.method() === 'PATCH') preferences[user.id] = body;
      return reply({ id: user.id, username: user.id, onboarded: true, interests: [], ...preferences[user.id] });
    }
    if (!rows[table]) return route.abort();
    const matches = row => row.user_id === user.id && [...url.searchParams].every(([key, value]) => {
      if (value === 'is.null') return row[key] == null;
      const stored = Array.isArray(row[key]) ? '{' + row[key].join(',') + '}' : String(row[key]);
      return !value.startsWith('eq.') || stored === value.slice(3);
    });
    if (req.method() === 'GET') {
      const found = rows[table].filter(matches);
      return reply(req.headers().accept?.includes('vnd.pgrst.object') ? found[0] ?? null : found);
    }
    if (req.method() === 'DELETE') {
      rows[table] = rows[table].filter(r => !matches(r));
      return reply([]);
    }
    if (req.method() === 'PATCH') {
      if (concurrentEdit && table === 'playback_queue') {
        concurrentEdit = false;
        const saved = rows.playback_queue.find(r => r.user_id === user.id);
        saved.tracks.push(tracks[1].id); // deliberate repeat, unlike the recommended First
      }
      const row = rows[table].find(matches);
      if (!row) return reply([]);
      Object.assign(row, body);
      return reply(table === 'playback_queue' ? [row] : row);
    }
    if (table === 'playback_queue') rows[table] = rows[table].filter(r => !matches(r));
    const row = { id: 'fixture-id', tracks: [], played_at: new Date().toISOString(), ...body };
    rows[table].push(row);
    return reply(row);
  });
  await page.addInitScript(() => {
    window.YT = {
      PlayerState: { PLAYING: 1, ENDED: 0, BUFFERING: 3 },
      Player: class {
        constructor(node, options) {
          node.textContent = 'Player fixture';
          this.events = options.events;
          this.events.onReady({ target: this });
        }
        getDuration() { return 180; }
        getCurrentTime() { return 0; }
        playVideo() { this.events.onStateChange({ data: 1 }); }
        pauseVideo() { this.events.onStateChange({ data: 2 }); }
        destroy() {}
      },
    };
  });
  const button = name => page.getByRole('button', { name, exact: true }).last();
  async function login(name) {
    await page.locator('[name=email]').fill(name + '@example.org');
    await page.locator('[name=password]').fill('fixture-only');
    await button('Log in').click();
    await button('Made for You').waitFor();
  }
  await page.goto('http://127.0.0.1:5189/');
  await login('firstuser');
  await button('Discover Something New').click();
  await page.getByRole('link', { name: 'Account' }).click();
  const artist = page.getByLabel('Search artists');
  await artist.fill('Arijit');
  await artist.press('Enter');
  await button('Genres').click();
  await page.getByLabel('Search genres').fill('Jazz');
  await button('Jazz').click();
  await button('Save profile').click();
  await page.getByText('Saved', { exact: true }).waitFor();
  assert.deepEqual(preferences.firstuser.interests, ['artist:Arijit Singh', 'genre:Jazz']);
  await page.getByText('Close', { exact: true }).click();
  await page.getByPlaceholder(/Search/).fill('First');
  await button('Add First to queue').locator('..').getByText('First', { exact: true }).click();
  await page.getByRole('heading', { name: 'Up next' }).waitFor();
  await button('Add suggestions').waitFor();
  assert.ok(recommendationCalls.some(url => url.searchParams.get('exclude') === tracks[0].id));
  await page.getByRole('heading', { name: 'Up next' }).locator('..').getByText('Second', { exact: true }).waitFor();
  await button('Queue').click();
  await page.getByText('Second', { exact: true }).waitFor();
  await button('Home').click();
  await page.getByTitle('Pause').waitFor();
  await page.getByTitle('Like', { exact: true }).click();
  await page.getByTitle('Unlike').waitFor();
  await page.getByTitle('Save to playlist').click();
  await page.getByPlaceholder('New playlist name').fill('Road');
  await button('Create').click();
  await page.getByText(/Add current song/).click();
  await page.getByText(/Already saved/).waitFor();
  await page.getByTitle('Next', { exact: true }).click();
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  await page.getByText(/Add current song/).click();
  await page.getByText(/Already saved/).waitFor();
  await page.getByTitle('Move up').last().click();
  await page.getByLabel('Playlist name').fill('Travel');
  await button('Rename').click();
  await button('Travel').waitFor();
  assert.deepEqual(rows.playlists[0].tracks, [tracks[1].id, tracks[0].id]);
  await page.getByTitle('Remove', { exact: true }).first().click();
  await page.getByText(/Add current song/).waitFor();
  await button('History').click();
  await page.getByText(/Skipped/).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  await page.getByTitle('Play', { exact: true }).waitFor();
  await page.getByTitle('Previous').click();
  await page.getByRole('heading', { name: 'First' }).waitFor();
  await page.getByPlaceholder(/Search/).fill('First');
  await button('Add First to queue').click();
  await page.getByTitle('Remove', { exact: true }).nth(2).waitFor();
  await page.getByTitle('Previous').click();
  await page.waitForTimeout(300);
  assert.equal(rows.playback_queue[0].current_position, 2);
  await page.reload();
  await page.getByTitle('Play', { exact: true }).waitFor();
  await page.getByTitle('Previous').click();
  await page.getByRole('heading', { name: 'Second' }).waitFor();
  await page.getByRole('link', { name: 'Account' }).click();
  await button('Log out').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await login('seconduser');
  await button('Queue').click();
  await page.getByText('No songs here yet.').waitFor();
  await page.getByRole('heading', { name: 'Nothing playing' }).waitFor();
  concurrentEdit = true;
  await page.getByPlaceholder(/Search/).fill('Second');
  await button('Add Second to queue').locator('..').getByText('Second', { exact: true }).click();
  await page.getByText(/Queue changed elsewhere/).waitFor();
  assert.deepEqual(rows.playback_queue.find(r => r.user_id === 'seconduser').tracks,
    [tracks[1].id, tracks[1].id]);
  assert.deepEqual(errors, []);
  assert.equal(rows.favorites.length, 1);
  assert.deepEqual(rows.playlists[0].tracks, [tracks[0].id]);
  assert.equal(rows.listens[0].skipped, true);
  console.log('Chrome account, search, player, library, history, Up Next and concurrent edit checks passed');
} finally {
  await browser?.close();
  await server.close();
}
