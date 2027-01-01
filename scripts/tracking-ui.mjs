// Tracking, similar titles and the update notice against an isolated fixture. Needs `npm run build`.
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:3018';
const server = spawn('node_modules/.bin/vite', ['preview', '--strictPort', '--host', '127.0.0.1', '--port', '3018'], { stdio: 'ignore' });
const shots = process.env.SHOTS, actions = [], outside = [];
let browser, linked = false;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* starting */ } await delay(250); }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('ohara-reader.suwayomi-servers.v1', JSON.stringify([{ id: 'f', name: 'F', url: 'https://suwayomi.fixture.invalid' }]));
    window.opened = [];
    window.OharaReaderApp = { open: url => window.opened.push(url), takeLink: () => { const link = window.link || ''; window.link = ''; return link; } };
  });
  await context.route(url => url.origin !== origin, route => {
    const url = new URL(route.request().url());
    outside.push(url.host);
    if (url.host === 'api.github.com') return route.fulfill({ json: { tag_name: 'v99.0.0', html_url: 'https://github.com/x/y/releases/tag/v99.0.0' } });
    if (url.host === 'graphql.anilist.co') return route.fulfill({ json: { data: { Page: { media: [{ id: 1, title: { romaji: 'Obra' }, recommendations: { nodes: [{ rating: 9, mediaRecommendation: { id: 2, type: 'MANGA', isAdult: false, title: { romaji: 'Otra obra' }, coverImage: { large: '' }, startDate: { year: 2020 }, averageScore: 80 } }] } }] } } } });
    return route.abort();
  });
  await context.route(origin + '/api/**', route => {
    const url = new URL(route.request().url()), body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
    const ok = json => route.fulfill({ json }), name = url.pathname.split('/').pop(), q = body.query || '';
    if (name === 'auth') return ok({ connected: true, serverUrl: 'https://suwayomi.fixture.invalid', version: 'f' });
    if (name === 'action') { actions.push(body); if (body.action === 'track.bind') linked = true; if (body.action === 'track.unbind') linked = false; return ok({ ok: true }); }
    if (q.includes('OharaTrackRecords')) return ok({ trackRecords: { nodes: linked ? [{ id: 7, trackerId: 2, title: 'Obra', status: 1, lastChapterRead: 3, totalChapters: 0, displayScore: '', remoteUrl: 'https://anilist.co/manga/1' }] : [] } });
    if (q.includes('OharaSearchTracker')) return ok({ searchTracker: { trackSearches: [{ remoteId: '132214', title: 'Obra', publishingType: 'Manga', startDate: '2019-01-01', totalChapters: 12 }] } });
    if (q.includes('trackers')) return ok({ trackers: { nodes: [{ id: 2, name: 'AniList', icon: '/i', authUrl: 'https://anilist.co/api/v2/oauth/authorize?client_id=1&response_type=token', isLoggedIn: true, scores: ['0', '5', '10'], statuses: [{ name: 'Reading', value: 1 }, { name: 'Completed', value: 2 }] }, { id: 1, name: 'MyAnimeList', icon: '/i', authUrl: 'https://myanimelist.net/v1/oauth2/authorize?client_id=1', isLoggedIn: false }, { id: 3, name: 'Kitsu', icon: '/i', authUrl: null, isLoggedIn: false }] } });
    if (q.includes('query Work(')) return ok({ manga: { id: 8, title: 'Obra', sourceId: '5' }, chapters: { totalCount: 1, nodes: [{ id: 1, name: 'Capítulo 1', chapterNumber: 1, sourceOrder: 1, pageCount: 3 }] } });
    if (q.includes('OharaDiscoverySources')) return ok({ sources: { totalCount: 1, nodes: [{ id: '5', name: 'Uno', lang: 'es', supportsLatest: true }] } });
    return ok({});
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  page.setDefaultTimeout(8000);
  const shot = async name => { if (shots) await page.screenshot({ path: shots + '/' + name + '.png' }); };
  const expect = (value, message) => { if (!value) throw Error(message + ' ' + JSON.stringify(actions)); };
  const settled = async action => { for (let i = 0; i < 40 && !actions.some(a => a.action === action); i++) await delay(50); return actions.find(a => a.action === action)?.input; };

  await page.goto(origin + '/');
  await page.getByText('Ohara Reader 99.0.0 ya está disponible').waitFor();
  await shot('aviso');
  await page.getByRole('button', { name: 'Ahora no' }).click();
  await page.reload(); await delay(500);
  expect(!await page.locator('.app-notice').count(), 'A dismissed version came back');
  expect(outside.filter(h => h === 'api.github.com').length === 1, 'Asked GitHub more than once a day');

  await page.goto(origin + '/settings/tracking');
  await page.locator('div.st-row').filter({ hasText: 'MyAnimeList' }).waitFor();
  await shot('cuentas');
  await page.locator('div.st-row').filter({ hasText: 'MyAnimeList' }).getByRole('button').click();
  const login = new URL(await page.evaluate(() => window.opened.at(-1)));
  const state = JSON.parse(login.searchParams.get('state'));
  expect(login.host === 'myanimelist.net' && state.redirectUrl === 'ohara-reader://tracker-oauth' && state.nonce.length === 48, 'Wrong sign-in link');
  const comeBack = nonce => page.evaluate(link => { window.link = link; window.dispatchEvent(new Event('ohara:link')); }, 'ohara-reader://tracker-oauth?code=abc&state=' + encodeURIComponent(JSON.stringify({ ...state, nonce })));
  await comeBack(state.nonce);
  await page.getByText('Cuenta conectada').waitFor();
  expect((await settled('track.loginOAuth'))?.trackerId === 1, 'The answer did not reach the server');
  await comeBack('forged');
  await page.getByText('El acceso caducó o no se inició desde aquí').waitFor();
  expect(actions.filter(a => a.action === 'track.loginOAuth').length === 1, 'A forged answer was accepted');
  await page.locator('div.st-row').filter({ hasText: 'Kitsu' }).getByRole('button').click();
  await page.getByLabel('Usuario o correo').fill('u'); await page.getByLabel('Contraseña').fill('p');
  await page.getByRole('button', { name: 'Entrar' }).click();
  expect((await settled('track.login'))?.username === 'u', 'Credentials sign-in failed');

  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  await page.locator('.chapter-open').first().waitFor();
  expect(!outside.includes('graphql.anilist.co'), 'AniList was asked before opening the section');
  await page.getByRole('button', { name: 'Detalles' }).click();
  await page.getByRole('button', { name: 'Enlazar' }).click();
  await page.locator('.track-hit').click();
  expect((await settled('track.bind'))?.remoteId === '132214', 'Link failed');
  await page.getByLabel('Estado').selectOption('2');
  expect((await settled('track.update'))?.status === 2, 'Status was not sent');
  await shot('ficha');
  await page.getByRole('button', { name: 'Parecidos' }).click();
  await page.locator('.similar a').filter({ hasText: 'Otra obra' }).waitFor();
  expect(await page.locator('.similar a').getAttribute('href') === '/?view=search&q=Otra%20obra', 'Wrong link');
  expect(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), 'The page overflows');
  await shot('parecidos');
  if (errors.length) throw Error(errors.join('\n'));
  console.log('Tracking flow passed');
} finally { await browser?.close(); server.kill(); }
