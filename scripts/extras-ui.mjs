// Linking the whole library, importing a list, statistics and the widget link, against an isolated fixture. Needs `npm run build`.
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:3020', shots = process.env.SHOTS;
const server = spawn('node_modules/.bin/vite', ['preview', '--strictPort', '--host', '127.0.0.1', '--port', '3020'], { stdio: 'ignore' });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const actions = [], library = [], bound = new Set();
const works = [{ id: 8, title: 'Ataque a los titanes' }, { id: 9, title: 'Igual' }, { id: 10, title: 'Dudosa' }].map(w => ({ ...w, sourceId: '5', inLibrary: true, thumbnailUrl: '/c', categories: { nodes: [] } }));
const day = n => String(Math.floor((Date.now() - n * 86400000) / 1000));
const chapters = [1, 2, 3].map(n => ({ id: n, name: 'Capítulo ' + n, chapterNumber: n, sourceOrder: n, pageCount: 2, lastPageRead: 0, isRead: n === 1 }));
let browser;
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* starting */ } await delay(250); }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('ohara-reader.suwayomi-servers.v1', JSON.stringify([{ id: 'f', name: 'F', url: 'https://suwayomi.fixture.invalid' }]));
    window.widget = [];
    window.OharaReaderApp = { open: () => {}, widget: json => window.widget.push(JSON.parse(json)), canPinWidget: () => true, pinWidget: () => { window.pinned = true; }, takeLink: () => { const link = window.link || ''; window.link = ''; return link; } };
  });
  await context.route(url => url.origin !== origin, route => route.request().url().includes('graphql.anilist.co')
    ? route.request().postData().includes('MediaListCollection') ? route.request().postData().includes('nadie') ? route.fulfill({ status: 404, json: {} }) : route.fulfill({ json: { data: { MediaListCollection: { lists: [{ entries: [{ progress: 7, status: 'CURRENT', media: { title: { romaji: 'Shingeki no Kyojin' } } }] }, { entries: [{ progress: 7, status: 'CURRENT', media: { title: { romaji: 'Shingeki no Kyojin' } } }] }] } } } })
    : route.fulfill({ json: { data: { Page: { media: [{ title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan' }, synonyms: ['Ataque a los titanes'] }] } } } }) : route.abort());
  await context.route(origin + '/api/**', route => {
    const url = new URL(route.request().url()), body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
    const ok = json => route.fulfill({ json }), name = url.pathname.split('/').pop(), q = body.query || '', v = body.variables || {};
    if (name === 'auth') return ok({ connected: true, serverUrl: 'https://suwayomi.fixture.invalid', version: 'f' });
    if (name === 'action') { actions.push(body); if (body.action === 'track.bind') bound.add(body.input.mangaId); return ok({ ok: true }); }
    if (name === 'library') { library.push(body); return ok({ ok: true }); }
    if (name === 'image') return route.fulfill({ contentType: 'image/png', body: png });
    if (name === 'chapter-pages') return ok({ fetchChapterPages: { pages: ['/a', '/b'], chapter: { id: body.chapterId, pageCount: 2 } } });
    if (name === 'fetch-manga') return ok({ fetchMangaAndChapters: { manga: { id: 30, title: 'x' }, chapters: [1, 2, 3, 4].map(n => ({ id: 300 + n, chapterNumber: n })) } });
    if (name === 'browse') return ok({ fetchSourceManga: { hasNextPage: false, mangas: /kyojin/i.test(body.query) ? [{ id: 30, title: 'Ataque a los Titanes', sourceId: '5' }] : [] } });
    if (q.includes('OharaLinked')) return ok({ trackRecords: { totalCount: bound.size, nodes: [...bound].slice(v.offset).map(mangaId => ({ mangaId })) } });
    if (q.includes('OharaSuwayomiLibraryPage')) return ok({ mangas: { totalCount: works.length, pageInfo: { hasNextPage: false }, nodes: works.slice(v.offset) } });
    if (q.includes('OharaSearchTracker')) { const t = v.input.query; return ok({ searchTracker: { trackSearches: t === 'Igual' ? [{ remoteId: '1', title: 'Igual' }] : t === 'Shingeki no Kyojin' ? [{ remoteId: '2', title: 'Shingeki no Kyojin' }] : t === 'Dudosa' ? [{ remoteId: '3', title: 'Dudosa: la precuela' }] : [] } }); }
    if (q.includes('trackers')) return ok({ trackers: { nodes: [{ id: 1, name: 'MyAnimeList', icon: '/i', isLoggedIn: true }] } });
    if (q.includes('OharaReadTotal')) return ok({ chapters: { totalCount: 1234 } });
    if (q.includes('OharaReadings')) return ok({ chapters: { pageInfo: { hasNextPage: false }, nodes: [0, 0, 1, 2, 9].map(n => ({ lastReadAt: day(n), isRead: true, manga: { id: 8, title: n ? 'Igual' : 'Dudosa', genre: ['Action', 'Drama'] } })) } });
    if (q.includes('query History(')) return ok({ chapters: { nodes: [{ ...chapters[0], lastReadAt: day(0), manga: works[0] }], pageInfo: { hasNextPage: false } } });
    if (q.includes('OharaUpNext')) return ok({ m8: { nodes: [chapters[1]] } });
    if (q.includes('query Work(')) return ok({ manga: works[0], chapters: { totalCount: 3, nodes: chapters } });
    if (q.includes('OharaDiscoverySources')) return ok({ sources: { totalCount: 1, nodes: [{ id: '5', name: 'Uno', lang: 'es' }] } });
    if (q.includes('ategories')) return ok({ categories: { nodes: [] } });
    return ok({});
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(9000);
  const shot = async name => { if (shots) await page.screenshot({ path: shots + '/' + name + '.png', fullPage: true }); };
  const expect = (value, message) => { if (!value) throw Error(message + ' ' + JSON.stringify(actions)); };
  const fits = async where => expect(!await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), where + ' overflows');

  await page.goto(origin + '/settings/link');
  await page.getByRole('button', { name: 'Buscar coincidencias' }).click();
  await page.getByRole('button', { name: 'Enlazar 2 obras' }).waitFor();
  expect(!actions.length, 'Something was sent before confirming');
  expect(await page.getByLabel('Dudosa').inputValue() === '', 'A doubtful match was chosen alone');
  await shot('enlazar'); await fits('Linking');
  await page.getByRole('button', { name: 'Enlazar 2 obras' }).click();
  await page.getByText('2 obras enlazadas.').waitFor();
  expect(JSON.stringify(actions.filter(a => a.action === 'track.bind').map(a => [a.input.mangaId, a.input.remoteId]).sort()) === '[[8,"2"],[9,"1"]]', 'Wrong links');

  await page.goto(origin + '/settings/import');
  const xml = '<?xml version="1.0"?><myanimelist><myinfo/>' + [['Shingeki no Kyojin', 2, 'Reading'], ['No existe', 0, 'Plan to Read'], ['Dejada', 5, 'Dropped']].map(([t, n, s]) => `<manga><manga_title><![CDATA[${t}]]></manga_title><my_read_chapters>${n}</my_read_chapters><my_status>${s}</my_status></manga>`).join('') + '</myanimelist>';
  await page.getByLabel('Elegir el archivo').setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('hola') });
  await page.getByText('Ese archivo no es una lista').waitFor();
  await page.getByLabel('Elegir el archivo').setInputFiles({ name: 'mangalist.xml.gz', mimeType: 'application/gzip', buffer: gzipSync(xml) });
  await page.getByRole('button', { name: 'Buscar 2 obras' }).click();
  await page.getByRole('button', { name: 'Añadir 1 a mi biblioteca' }).waitFor();
  expect(!library.length, 'The library changed before confirming');
  await shot('importar'); await fits('Import');
  await page.getByRole('button', { name: 'Añadir 1 a mi biblioteca' }).click();
  await page.getByText('1 obra añadida a tu biblioteca.').waitFor();
  expect(library.length === 1 && JSON.stringify(actions.find(a => a.action === 'chapters.update')?.input.ids) === '[301,302]', 'Wrong import');

  await page.getByLabel('Usuario de AniList').fill('nadie');
  await page.getByRole('button', { name: 'Traer lista' }).click();
  await page.getByText('No hay ninguna lista pública').waitFor();
  await page.getByLabel('Usuario de AniList').fill('alguien');
  await page.getByRole('button', { name: 'Traer lista' }).click();
  await page.getByRole('button', { name: 'Buscar 1 obra' }).click();
  await page.getByText('leídos 7').waitFor();
  await shot('anilist');

  await page.goto(origin + '/settings/stats');
  await page.getByText('1234').or(page.getByText('1.234')).waitFor();
  await page.locator('.stat-tiles div').filter({ hasText: 'Racha actual' }).getByText('3 días').waitFor();
  await page.locator('.stat-bars button').last().click();
  await page.locator('.stat-days p').getByText('2 capítulos').waitFor();
  await page.locator('.stat-ranking').first().getByText('Acción').waitFor();
  await shot('estadisticas'); await fits('Statistics');

  await page.goto(origin + '/settings/appearance');
  await page.getByRole('button', { name: /Añadir widget/ }).click();
  expect(await page.evaluate(() => window.pinned), 'The widget was not offered');
  await page.goto(origin + '/');
  await page.waitForFunction(() => window.widget.length);
  const given = await page.evaluate(() => window.widget.at(-1));
  expect(given.chapter === 'Cap. 2' && given.chapterId === '2' && given.manga === '8' && given.cover.length > 100, 'Wrong widget ' + JSON.stringify({ ...given, cover: given.cover.length }));
  for (const chapter of [2, 3, 3]) {
    await page.evaluate(link => { window.link = link; window.dispatchEvent(new Event('ohara:link')); }, 'ohara-reader://read?manga=8&source=5&chapter=' + chapter);
    await page.waitForFunction(n => document.querySelector('.oh-top strong')?.textContent === '#' + n && document.querySelector('[data-step="0"] img'), chapter);
    await delay(300);
  }
  if (errors.length) throw Error(errors.join('\n'));
  console.log('Extras flow passed');
} finally { await browser?.close(); server.kill(); }
