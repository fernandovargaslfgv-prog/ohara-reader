// Reads across chapters with real touches against an isolated fixture. Needs `npm run build`.
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
let failBrowse = false, lostChapter = 0;
const progress = [], sent = [];

const origin = 'http://127.0.0.1:3017';
const server = spawn('node_modules/.bin/vite', ['preview', '--strictPort', '--host', '127.0.0.1', '--port', '3017'], { stdio: 'ignore' });
let browser;
const svg = text => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#eee"/><text x="40" y="300" font-size="48">${text}</text></svg>`;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* starting */ } await delay(250); }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES' });
  await context.addInitScript(() => localStorage.setItem('ohara-reader.suwayomi-servers.v1', JSON.stringify([{ id: 'f', name: 'F', url: 'https://suwayomi.fixture.invalid' }])));
  const chapters = [1, 2, 3].map(n => ({ id: n, name: 'Capítulo ' + n, chapterNumber: n, sourceOrder: n, pageCount: 3, lastPageRead: n === 2 ? 2 : 0, isRead: n === 2, scanlator: 'x' }));
  let broken = false;
  await context.route('**/api/**', route => {
    const request = route.request(), url = new URL(request.url()), body = request.method() === 'POST' ? request.postDataJSON() : {};
    const ok = json => route.fulfill({ json });
    const name = url.pathname.split('/').pop();
    if (name === 'auth') return ok({ connected: true, serverUrl: 'https://suwayomi.fixture.invalid', version: 'f' });
    if (name === 'chapter-pages' && lostChapter && body.chapterId === lostChapter) return route.fulfill({ status: 502, json: { error: 'Invalid user access(11302)' } });
    if (name === 'fetch-manga') return ok({ fetchMangaAndChapters: { manga: { id: 20, title: 'Obra' }, chapters: [{ id: 31, chapterNumber: 1 }, { id: 33, chapterNumber: 3 }] } });
    if (name === 'action') { sent.push(body); return ok({ ok: true }); }
    if (name === 'progress') { progress.push(body); return ok({ ok: true }); }
    if (name === 'chapter-pages') return broken ? route.fulfill({ status: 502, json: { error: 'La fuente no responde' } }) : ok({ fetchChapterPages: { pages: [0, 1, 2].map(p => `/c${body.chapterId}p${p}`), chapter: { id: body.chapterId, pageCount: 3 } } });
    if (name === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: svg(url.searchParams.get('path')) });
    if (name === 'browse' && failBrowse) { failBrowse = false; return route.fulfill({ status: 502, json: { error: 'La fuente falló' } }); }
    if (name === 'browse' && body.kind === 'SEARCH') return ok({ fetchSourceManga: { hasNextPage: false, mangas: [{ id: 19, title: 'Obra a color', sourceId: body.sourceId }, { id: 20, title: 'OBRA!', sourceId: body.sourceId }] } });
    if (name === 'browse') return ok({ fetchSourceManga: { hasNextPage: false, mangas: [{ id: 8, title: 'Obra', sourceId: '5' }] } });
    if (name === 'graphql') {
      const q = body.query || '';
      if (q.includes('OharaDiscoverySources')) return ok({ sources: { totalCount: 2, nodes: [{ id: '5', name: 'Uno', lang: 'es', supportsLatest: true }, { id: '6', name: 'Dos', lang: 'es', supportsLatest: true }] } });
      if (q.includes('query Work(')) return ok({ manga: { id: 8, title: 'Obra', sourceId: '5' }, chapters: { totalCount: 3, nodes: chapters } });
      if (q.includes('OharaSourceFilters')) return ok({ source: { filters: [] } });
      if (q.includes('ategories')) return ok({ categories: { nodes: [] } });
      return ok({ chapters: { nodes: [], pageInfo: { hasNextPage: false } } });
    }
    return ok({ ok: true });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const at = async (chapter, n) => {
    await page.waitForFunction(([c, p]) => document.querySelector('.oh-top strong')?.textContent === '#' + c && document.querySelector('.oh-bottom b')?.textContent.replace(/\s+/g, '').startsWith(p + '/') && document.querySelector('[data-step="0"] img'), [chapter, n]);
    await delay(60);
  };
  const open = async n => {
    await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
    await page.locator('.chapter-open').filter({ hasText: 'Cap. ' + n }).click();
  };
  const forward = async () => { await page.touchscreen.tap(40, 400); await delay(700); };
  const back = async () => { await page.touchscreen.tap(350, 400); await delay(700); };
  const cdp = await context.newCDPSession(page);
  const swipe = async (x1, y1, x2, y2) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + (x2 - x1) * i / 8, y: y1 + (y2 - y1) * i / 8 }] }); await delay(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await delay(700);
  };

  // Taps (right to left). Chapter 2 was already read: it must start over.
  await open(1); await at(1, 1); await forward(); await at(1, 2); await forward(); await at(1, 3);
  await forward(); await at(2, 1);
  await back(); await at(1, 3);
  // Swipes.
  await swipe(60, 400, 330, 400); await at(2, 1);
  await forward(); await forward(); await at(2, 3);
  // A failure is visible in the reader and can be retried.
  broken = true;
  await page.evaluate(() => 0); await swipe(60, 400, 330, 400);
  const prefetched = await page.locator('.oh-top strong').textContent() === '#3';
  if (!prefetched) { await page.getByText('La fuente no responde').waitFor(); broken = false; await page.getByText('Reintentar', { exact: true }).click(); }
  broken = false; await at(3, 1);
  // The last chapter says so and stays put.
  await forward(); await forward(); await at(3, 3); await forward();
  await page.getByText('Has llegado al último capítulo disponible').waitFor();
  await at(3, 3);
  // Finishing a chapter tells the linked sites, after it was saved and once per chapter.
  const told = sent.filter(a => a.action === 'track.progress');
  if (!told.length || told.length > 3 || told.some(a => a.input.mangaId !== 8)) throw Error('Linked sites were not told once per chapter ' + JSON.stringify(sent));
  // Back leaves the reader in one step even after several chapters.
  await page.goBack(); await page.locator('.chapter-tools').waitFor();

  // Failure without prefetch: two taps right after opening a chapter on its last page.
  await open(1); await at(1, 1); broken = true;
  await page.getByLabel('Capítulo siguiente').click();
  await page.getByText('La fuente no responde').waitFor();
  broken = false; await page.getByText('Reintentar', { exact: true }).click(); await at(2, 1);

  // Webtoon: pulling past the end opens the next chapter.
  await page.evaluate(() => localStorage.setItem('ohara.reader.global.v1', JSON.stringify({ mode: 'webtoon' })));
  await open(1); await page.locator('.oh-strip img').first().waitFor(); await delay(400);
  await page.locator('.oh-strip').evaluate(n => { n.scrollTop = n.scrollHeight; }); await delay(500);
  await page.locator('.oh-strip').evaluate(n => { n.scrollTop = n.scrollHeight; }); await delay(300);
  await page.locator('.oh-next').getByText('Capítulo 2').waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await swipe(200, 420, 200, 180);
  await page.waitForFunction(() => document.querySelector('.oh-top strong')?.textContent === '#2');

  // Sources switch in place.
  await page.goto(origin + '/?view=explore&sourceId=5');
  await page.evaluate(() => { window.stillHere = true; });
  await page.locator('.source-quick button').filter({ hasText: 'Dos' }).click();
  await page.locator('.source-quick [aria-pressed=true]').filter({ hasText: 'Dos' }).waitFor();
  await page.locator('.or-cover-card').first().waitFor();
  if (!await page.evaluate(() => window.stillHere && location.search.includes('sourceId=6'))) throw Error('Switching source reloaded the page');
  // Tapping the source already chosen after a failure tries again instead of showing an empty catalog.
  const chip = name => page.locator('.source-quick button').filter({ hasText: name });
  failBrowse = true;
  await chip('Uno').click();
  await page.getByRole('button', { name: 'Reintentar' }).waitFor();
  await chip('Uno').click();
  await page.locator('.or-cover-card').first().waitFor({ timeout: 5000 });
  // A failing source is flagged, and the flag goes away when it answers again.
  failBrowse = true;
  await chip('Dos').click();
  await page.locator('.source-quick [data-broken]').filter({ hasText: 'Dos' }).waitFor();
  await chip('Dos').click();
  await page.locator('.or-cover-card').first().waitFor();
  if (await page.locator('.source-quick [data-broken]').count()) throw Error('A recovered source stayed flagged');
  // One box: both destinations appear while typing, and covers start in the upper half.
  const top = await page.locator('.or-cover-card').first().evaluate(n => n.getBoundingClientRect().top);
  if (top > 844 * 0.45) throw Error('Covers start too low: ' + top);
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Explore overflows');
  if (process.env.SHOT_EXPLORE) await page.screenshot({ path: process.env.SHOT_EXPLORE });
  await page.locator('.catalog-bar input').fill('obra');
  if (await page.locator('.catalog-scope a').getAttribute('href') !== '/?view=search&q=obra') throw Error('Wrong global search link');
  await page.locator('.catalog-bar input').fill('');

  // A chapter its source refuses is found in another one; progress stays with the original chapter.
  await page.evaluate(() => localStorage.setItem('ohara.reader.global.v1', JSON.stringify({ mode: 'paged' })));
  await chip('Uno').click();
  await page.locator('.or-cover-card').first().click();
  lostChapter = 3;
  await page.locator('.chapter-row .chapter-open').filter({ hasText: 'Cap. 3' }).click();
  await page.locator('.chapter-rescue b').filter({ hasText: 'Dos' }).waitFor();
  if (process.env.SHOT_RESCUE) await page.screenshot({ path: process.env.SHOT_RESCUE });
  await page.getByRole('button', { name: 'Leer aquí' }).click();
  await page.locator('.oh-top small').filter({ hasText: 'Desde Dos' }).waitFor();
  await page.waitForSelector('[data-step="0"] img', { state: 'attached' });
  await page.keyboard.press('ArrowLeft');
  await page.waitForSelector('[data-step="0"] img[alt="Página 2"]', { state: 'attached' });
  await delay(700);
  if (progress.at(-1)?.chapterId !== 3 || progress.at(-1)?.page !== 1) throw Error('Borrowed pages lost the original progress ' + JSON.stringify(progress));

  // Incognito: nothing else is written.
  const written = progress.length, toldBefore = sent.length;
  await page.getByLabel('Ajustes del lector').click();
  await page.getByRole('switch', { name: 'Modo incógnito' }).click();
  await page.locator('.oh-heading button').click();
  await page.locator('.oh-incognito').waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.waitForSelector('[data-step="0"] img[alt="Página 3"]', { state: 'attached' });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ohara:volume', { detail: -1 })));
  await page.waitForSelector('[data-step="0"] img[alt="Página 2"]', { state: 'attached' });
  await delay(700);
  if (progress.length !== written || sent.length !== toldBefore) throw Error('Incognito saved progress');
  if (errors.length) throw Error(errors.join('\n'));
  console.log('Reader chapter flow passed');
} catch (e) {
  if (process.env.FAILSHOT) await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: process.env.FAILSHOT });
  throw e;
} finally { await browser?.close(); server.kill('SIGTERM'); }
