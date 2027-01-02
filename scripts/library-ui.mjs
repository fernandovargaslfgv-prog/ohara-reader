// Home cards, missing chapters, remembered source and saving ahead, against an isolated fixture. Needs `npm run build`.
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:3019', shots = process.env.SHOTS;
const server = spawn('node_modules/.bin/vite', ['preview', '--strictPort', '--host', '127.0.0.1', '--port', '3019'], { stdio: 'ignore' });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAA8CAIAAACb22+3AAAAOUlEQVR4nO3NQQkAAAgEsAtnBSvYP4IxRBjsv1TPiYjFYrFYLBaLxWKxWCwWi8VisVgsFovF4k/xAvDsVyjdUuc2AAAAAElFTkSuQmCC', 'base64');
const actions = [], progress = [], opened = [], left = [];
let browser, history = [], broken = new Set(), live = false, slow = false, twin = false, sick = false, dark = false, news = false, half = false, asked = 0, dead = '', cut = false, gone = false, meta = [];
const row = (id, n, more) => ({ id, name: 'Capítulo ' + n, chapterNumber: n, sourceOrder: n, pageCount: 2, lastPageRead: 0, isRead: false, ...more });
const own = [1, 2, 5].map(n => row(n, n, { isRead: true, lastPageRead: 1 })), copy = [1, 2, 3, 4, 5].map(n => row(100 + n, n));
const work = { id: 8, title: 'Una obra con un título larguísimo que nunca cabe en la tarjeta', sourceId: '5', thumbnailUrl: '/c', inLibrary: true, status: 'ONGOING', genre: ['Action', 'Comedy'], categories: { nodes: [] } };
try {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(origin)).ok) break; } catch { /* starting */ } await delay(250); }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', serviceWorkers: 'block' });
  await context.addInitScript(() => localStorage.setItem('ohara-reader.suwayomi-servers.v1', JSON.stringify([{ id: 'f', name: 'F', url: 'https://suwayomi.fixture.invalid' }])));
  await context.route(url => url.origin !== origin, route => route.abort());
  await context.route(origin + '/api/**', route => {
    const url = new URL(route.request().url()), body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
    const ok = json => route.fulfill({ json }), name = url.pathname.split('/').pop(), q = body.query || '', id = body.variables?.id;
    if (name === 'auth') return ok({ connected: true, serverUrl: 'https://suwayomi.fixture.invalid', version: 'f' });
    if (name === 'action') { actions.push(body); if (body.action === 'manga.loan') meta = [{ key: 'ohara.loan', value: body.input.value }]; return ok({ ok: true }); }
    if (name === 'progress') { progress.push(body); const c = [...own, ...copy].find(x => x.id === body.chapterId); if (c && live) Object.assign(c, { lastPageRead: body.page, isRead: body.done }); return ok({ ok: true }); }
    if (name === 'image' && dark && /%2Fc[1-9]p|\/c[1-9]p/.test(route.request().url() + JSON.stringify(body))) return route.fulfill({ status: 502, json: { error: 'Suwayomi respondió (522)' } });
    if (name === 'image') return route.fulfill({ contentType: 'image/png', body: png });
    if (name === 'chapter-pages') { opened.push(body.chapterId); return broken.has(body.chapterId) ? route.fulfill({ status: 502, json: { error: 'HTTP 404' } }) : ok({ fetchChapterPages: { pages: [0, 1].map(p => `/c${body.chapterId}p${p}`), chapter: { id: body.chapterId, pageCount: 2 } } }); }
    if (name === 'browse' && (cut || body.sourceId === dead)) { asked++; return ok({ fetchSourceManga: { hasNextPage: false, mangas: [] } }); }
    if (name === 'browse' && dead) return ok({ fetchSourceManga: { hasNextPage: false, mangas: [{ id: 20, title: work.title, sourceId: body.sourceId }] } });
    if (name === 'user') return ok({ user: { id: 1, username: 'f', roles: ['ADMIN'], permissions: [] } });
    if (name === 'extensions') { gone ||= body.action === 'uninstall'; return ok({ ok: true }); }
    if (q.includes('OharaSources') || q.includes('VerifyExtension')) { const nodes = q.includes('extensionStores') ? [] : ['5', '6'].filter(x => !(gone && x === '5')).map(x => ({ pkgName: 'p' + x, name: x === '5' ? 'Uno' : 'Dos', lang: 'es', versionName: '1', isInstalled: true, hasUpdate: false, iconUrl: '/i', source: { nodes: [{ id: x, name: x === '5' ? 'Uno' : 'Dos', lang: 'es', isConfigurable: false }] } })); const all = { totalCount: nodes.length, nodes: body.variables?.pkg ? nodes.filter(n => n.pkgName === body.variables.pkg) : nodes }; return ok({ items: all, extensions: all }); }
    if (name === 'browse' && half && body.sourceId === '5') { asked++; return route.fulfill({ status: 502, json: { error: 'PKIX path building failed' } }); }
    if (name === 'browse' && sick) return route.fulfill({ status: 502, json: { error: 'PKIX path building failed' } });
    if (name === 'library') { left.push(body); return ok({ ok: true }); }
    if (name === 'browse') return ok({ fetchSourceManga: { hasNextPage: false, mangas: body.sourceId === '6' ? [{ id: 20, title: work.title, sourceId: '6' }] : [] } });
    if (name === 'fetch-manga') return (slow ? delay(1500) : Promise.resolve()).then(() => ok({ fetchMangaAndChapters: { manga: { id: 20, title: work.title }, chapters: body.mangaId === 8 || body.id === 8 ? own : copy } }));
    if (q.includes('query History(')) return ok({ chapters: { nodes: history, pageInfo: { hasNextPage: false } } });
    if (q.includes('OharaUpNext')) return ok({ ...(q.includes('m8:') ? { m8: { nodes: [] }, u8: { totalCount: 4 } } : {}), ...(q.includes('m9:') ? { m9: { nodes: [row(94, 4)] }, u9: { totalCount: 1 } } : {}), ...(q.includes('c8:') ? { c8: { nodes: copy.filter(c => !c.isRead && c.chapterNumber > 4) } } : {}) });
    if (q.includes('OharaLibraryNumbers')) return ok({ chapters: { totalCount: twin ? 8 : 3, nodes: [...own.map(c => ({ ...c, mangaId: 8 })), ...(twin ? copy.map(c => ({ ...c, mangaId: 30, isRead: c.chapterNumber < 3 })) : [])] } });
    if (q.includes('OharaChapterWork')) return ok({ chapter: { chapterNumber: own.find(c => c.id === id)?.chapterNumber, manga: work } });
    if (q.includes('OharaCopyChapter')) return ok({ chapters: { nodes: copy.filter(c => c.chapterNumber === body.variables.n) } });
    if (q.includes('OharaTrackRecords')) return ok({ trackRecords: { nodes: [{ id: 7, trackerId: 1, lastChapterRead: 2 }] } });
    if (q.includes('query Work(')) { const rows = id === 20 ? copy : own; return ok({ manga: id === 20 ? { id: 20, title: work.title, sourceId: '6' } : { ...work, meta, lastReadChapter: own[2] }, chapters: { totalCount: rows.length, nodes: rows } }); }
    if (q.includes('OharaDiscoverySources')) return ok({ sources: { totalCount: 2, nodes: [{ id: '5', name: 'Uno', lang: 'es', supportsLatest: news }, { id: '6', name: 'Dos', lang: 'es', supportsLatest: news }] } });
    if (q.includes('OharaSuwayomiLibraryPage')) return ok({ mangas: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [{ ...work, source: { id: '5', name: 'Uno', lang: 'es' } }, ...(twin ? [{ ...work, id: 30, sourceId: '6', source: { id: '6', name: 'Dos', lang: 'es' } }] : [])] } });
    if (q.includes('ategories')) return ok({ categories: { nodes: [] } });
    return ok({});
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  const shot = async name => { if (shots) await page.screenshot({ path: shots + '/' + name + '.png' }); };
  const expect = (value, message) => { if (!value) throw Error(message); };
  const until = async (check, message) => { for (let i = 0; i < 200; i++) { if (await check()) return; await delay(50); } throw Error(message); };
  const last = (manga, chapter) => ({ ...chapter, lastReadAt: '1790000000', manga });
  const savedIds = () => page.evaluate(async () => {
    const names = (await indexedDB.databases()).map(d => d.name).filter(n => n !== 'ohara-media-v1'), ids = [];
    for (const name of names) {
      const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = no; });
      if (db.objectStoreNames.contains('chapters')) ids.push(...(await new Promise(ok => { const r = db.transaction('chapters').objectStore('chapters').getAll(); r.onsuccess = () => ok(r.result); })).filter(c => c.status === 'complete').map(c => c.chapterId));
      db.close();
    }
    return ids.sort();
  });

  // Home: a finished chapter offers the next one, or says there is none.
  history = [last(work, own[2]), last({ ...work, id: 9, title: 'Corta' }, row(93, 3, { isRead: true }))];
  await page.goto(origin + '/');
  await page.getByRole('button', { name: 'Al día Una obra' }).waitFor();
  const cards = await page.locator('.or-continue-card').allInnerTexts();
  expect(/Corta\s+Cap\. 4/.test(cards[0]) && /Al día · 4 sin leer/.test(cards[1]), 'Wrong cards: ' + JSON.stringify(cards));
  await page.locator('.covers b').getByText('Al día · 4 sin leer').waitFor();
  await shot('inicio');
  await page.getByRole('button', { name: 'Al día Una obra' }).click();

  // Work page in Spanish, and the chapters the source skips.
  await page.locator('.work-tags').getByText('Acción').waitFor();
  await page.getByText('En publicación').waitFor();
  await page.getByRole('button', { name: /Al día · Releer/ }).waitFor();
  await page.getByText('Faltan 2 capítulos: 3–4').waitFor();
  await page.getByRole('button', { name: 'Buscarlos' }).click();
  await page.getByText('Dos tiene 2 de 2').waitFor();
  await shot('faltan');
  await page.getByRole('button', { name: 'Añadirlos' }).click();
  await page.getByText('Completado con Dos').waitFor();
  expect(await page.locator('.chapter-open').count() === 5, 'The list was not completed');
  await shot('completa');
  await until(() => actions.some(a => a.action === 'manga.loan' && JSON.parse(a.input.value).fill), 'The choice was not kept on the server');
  // Another device: nothing stored here, the server remembers.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('ohara.loans')) localStorage.removeItem(k); });
  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  await page.getByText('Completado con Dos').waitFor();
  await until(async () => await page.locator('.chapter-open').count() === 5, 'The other device does not see the same list');
  await page.locator('.chapter-open').filter({ hasText: 'Cap. 4' }).click();
  await page.locator('[data-step="0"] img').waitFor();
  await page.touchscreen.tap(40, 400); await delay(700);
  await until(() => progress.some(p => p.chapterId === 104 && p.done), 'Progress of the borrowed chapter was not saved');
  await until(() => actions.some(a => a.action === 'track.update' && a.input.lastChapterRead === 4), 'The site did not get the borrowed chapter');

  // The server's history names the copy; the app shows the original.
  copy[3].isRead = true;
  history = [last({ id: 20, title: work.title, sourceId: '6', inLibrary: false }, { ...copy[3] })];
  await page.goto(origin + '/');
  await until(async () => (await page.locator('.or-continue-card').allInnerTexts()).some(t => /Cap\. 5/.test(t)), 'The next chapter after a borrowed one is wrong');
  expect(await page.locator('.or-continue-card').count() === 1, 'The copy shows up as another work');

  // A source that fails: asked once, then the copy is used without asking.
  history = []; copy[3].isRead = false; meta = [];
  await page.evaluate(() => { const k = Object.keys(localStorage).find(x => x.startsWith('ohara.loans')); localStorage.removeItem(k); });
  broken = new Set([1, 2, 5]);
  const openWork = async n => { await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8'); await page.locator('.chapter-open').filter({ hasText: 'Cap. ' + n }).click(); };
  await openWork(1);
  await page.getByRole('button', { name: 'Leer aquí' }).click();
  await page.locator('[data-step="0"] img').waitFor();
  await openWork(2);
  await page.locator('[data-step="0"] img').waitFor();
  opened.length = 0;
  await openWork(5);
  await page.locator('[data-step="0"] img').waitFor();
  expect(!opened.includes(5) && opened.includes(105), 'The failing source was asked again: ' + opened);

  // Saving ahead, reading from the device and dropping what is finished.
  broken = new Set(); live = true;
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('ohara.loans') || k.startsWith('ohara.reader.pending')) localStorage.removeItem(k); });
  for (const c of own) Object.assign(c, { isRead: false, lastPageRead: 0 });
  await page.goto(origin + '/settings/downloads');
  await page.getByLabel('Descargar los siguientes al leer').selectOption('1');
  await page.getByRole('switch', { name: 'Borrar los ya leídos' }).click();
  await shot('descargas');
  await openWork(1);
  await until(async () => (await savedIds()).includes('2'), 'The next chapter was not saved');
  opened.length = 0; slow = true;
  await openWork(2);
  await page.locator('[data-step="0"] img').waitFor();
  expect(!opened.includes(2), 'A saved chapter was downloaded again');
  await until(async () => (await savedIds()).includes('5'), 'The following chapter was not saved');
  await page.touchscreen.tap(40, 400);
  await until(() => own[1].isRead, 'The saved chapter was not marked as read');
  // The server answers after the reader moved on: its newer page is our own.
  await delay(2500); slow = false;
  await page.getByRole('button', { name: 'Volver' }).first().click().catch(() => undefined);
  expect(!await page.getByText('avance más reciente').count(), 'Reading a saved chapter looks like a conflict');
  await openWork(1);
  await until(async () => !(await savedIds()).includes('2'), 'A finished chapter was not removed');
  expect((await savedIds()).includes('5'), 'An unread chapter was removed');
  // The list says what is kept here, and a chapter its source replaced still opens from the device.
  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  await page.locator('.chapter-open').filter({ hasText: 'Cap. 5' }).getByText('Guardado').waitFor();
  await shot('guardados');
  own[2].id = 55; opened.length = 0;
  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  await page.locator('.chapter-open').filter({ hasText: 'Cap. 5' }).getByText('Guardado').waitFor();
  await page.locator('.chapter-open').filter({ hasText: 'Cap. 5' }).click();
  await page.locator('[data-step="0"] img').waitFor();
  expect(!opened.includes(55), 'The saved copy of a replaced chapter was ignored');
  expect(await page.locator('.or-reader-progress-range').getAttribute('dir') === 'rtl', 'The page bar runs against the reading direction');
  await shot('barra');
  own[2].id = 5;
  // A download whose source fails is saved from another one.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('ohara.loans')) localStorage.removeItem(k); });
  own[1].isRead = false; broken = new Set([2]); opened.length = 0;
  await openWork(1);
  await until(async () => (await savedIds()).includes('2'), 'The failed download was not saved from another source');
  expect(opened.includes(102), 'The copy was not used: ' + opened);

  // The whole library at once.
  // One of the chapters it has is broken; that must not rule the source out.
  broken = new Set([104]); meta = []; actions.length = 0;
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('ohara.loans')) localStorage.removeItem(k); });
  await page.goto(origin + '/?view=library');
  await page.getByRole('link', { name: 'Capítulos que faltan' }).click();
  await page.getByText('Faltan 2: 3–4').waitFor();
  await page.getByRole('button', { name: 'Buscar en otras fuentes' }).click();
  await page.getByText('Dos: 2').waitFor();
  expect(!actions.length, 'Completed before confirming');
  await shot('huecos');
  await page.getByRole('button', { name: 'Completar 1 obra' }).click();
  await page.getByText('Completada con Dos').waitFor();
  await until(() => actions.some(a => a.action === 'manga.loan'), 'The library page did not keep the choice');
  // Unread means from the first page.
  Object.assign(own[0], { isRead: true, lastPageRead: 1 }); actions.length = 0;
  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  await page.getByRole('button', { name: 'Ordenar y filtrar' }).click();
  await page.getByRole('button', { name: 'Seleccionar', exact: true }).click();
  await page.getByRole('button', { name: 'Marcar como sin leer' }).last().click();
  await until(() => actions.some(a => a.action === 'chapters.update' && a.input.patch.isRead === false && !('lastPageRead' in a.input.patch)), 'Marking unread would make it the last chapter read');
  own[0].isRead = false;
  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  const again = page.locator('.chapter-open').filter({ hasText: 'Cap. 1' });
  await again.waitFor();
  expect(!/100/.test(await again.innerText()), 'An unread chapter still looks finished');
  await again.click();
  await page.locator('.oh-bottom b').getByText('1 / 2').waitFor();
  own[0].isRead = true;
  await page.goto(origin + '/settings/stats');
  // Inside a work, Back and the tab it was opened from both return to the page under it.
  await page.goto(origin + '/settings/stats');
  await page.goto(origin + '/?view=home');
  const cover = page.getByRole('button', { name: /título larguísimo/ }).last();
  for (const leave of [() => page.goBack(), () => page.getByRole('link', { name: 'Inicio' }).last().click(), () => page.getByRole('button', { name: 'Atrás' }).click()]) {
    await cover.click();
    await page.locator('.work-hero').waitFor();
    await leave();
    await page.locator('.work-hero').waitFor({ state: 'detached' });
    await cover.waitFor();
    await page.waitForFunction(() => location.pathname + location.search + location.hash === '/?view=home');
  }
  await cover.click();
  await page.locator('.chapter-open').first().click();
  await page.locator('.oh-bottom').waitFor();
  await page.goBack();
  await page.locator('.work-hero').waitFor();
  await page.getByRole('link', { name: 'Explorar' }).last().click();
  await page.locator('.work-hero').waitFor({ state: 'detached' });
  await page.goBack();
  await cover.waitFor();
  expect(!await page.locator('.work-hero').count(), 'Back from another tab reopened the work');

  // Once a day Home tells about chapters another source still has, and the list is ready to confirm.
  const forget = () => page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^ohara\.(loans|gap-watch|source-health)/.test(k)) localStorage.removeItem(k); });
  broken = new Set(); meta = []; actions.length = 0;
  await page.goto(origin + '/settings/stats'); await forget();
  await page.goto(origin + '/');
  await page.getByText('le faltan capítulos').waitFor({ timeout: 15000 });
  await shot('aviso');
  expect(!actions.length, 'The notice changed something by itself');
  await page.getByText('le faltan capítulos').click();
  await page.getByRole('button', { name: 'Completar 1 obra' }).waitFor();
  await page.goto(origin + '/');
  await page.getByRole('button', { name: 'Ahora no' }).click();
  await page.goto(origin + '/?view=library');
  await page.getByRole('link', { name: 'Capítulos que faltan' }).waitFor();
  expect(!await page.getByText('le faltan capítulos').count(), 'A dismissed notice came back');

  // A source that cannot work is skipped and named.
  await page.goto(origin + '/settings/stats'); await forget(); sick = true;
  await page.goto(origin + '/settings/gaps');
  await page.getByRole('button', { name: 'Buscar en otras fuentes' }).click();
  await page.getByText('1 fuente no responde').click();
  await page.getByText('Dos. Se vuelven').waitFor();
  await shot('descanso');
  sick = false;
  await page.getByRole('button', { name: 'Probarlas ya' }).click();
  expect(!await page.getByText('1 fuente no responde').count(), 'The source was not given another chance');
  await page.getByRole('button', { name: 'Buscar en otras fuentes' }).click();
  await page.getByText('Dos: 2').waitFor();

  // The pages are listed but their images do not load: the chapter is looked for elsewhere, once.
  await page.goto(origin + '/settings/stats'); await forget(); dark = true; meta = [];
  Object.assign(own[0], { isRead: false, lastPageRead: 0 });
  await page.evaluate(async () => { for (const d of await indexedDB.databases()) await new Promise(ok => { const r = indexedDB.deleteDatabase(d.name); r.onsuccess = r.onerror = r.onblocked = ok; }); });
  await openWork(1);
  await page.getByText('Está en Dos').waitFor({ timeout: 15000 });
  await shot('imagenes');
  await page.getByRole('button', { name: 'Leer aquí' }).click();
  await page.locator('[data-step="0"] img').waitFor();
  await openWork(2);
  await page.locator('[data-step="0"] img').waitFor({ timeout: 15000 });
  dark = false;

  // News: one broken source is named without an alarm, and not asked again.
  await page.goto(origin + '/settings/stats'); await forget(); news = half = true;
  await page.goto(origin + '/?view=updates');
  await page.getByText('1 fuente no da novedades ahora').click();
  await page.getByText('Uno. Se vuelven').waitFor();
  expect(!await page.getByRole('alert').count(), 'One broken source raises an alarm');
  await shot('novedades');
  const before = asked;
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('ohara.today')) localStorage.removeItem(k); });
  await page.goto(origin + '/?view=updates');
  await page.getByText('1 fuente no da novedades ahora').waitFor(); await delay(1000);
  expect(asked === before, 'A source that cannot work was asked again');
  half = false;
  await page.getByText('1 fuente no da novedades ahora').click();
  await until(() => page.getByRole('button', { name: 'Probarlas ya' }).isEnabled(), 'The check never ends');
  await page.getByRole('button', { name: 'Probarlas ya' }).click();
  await page.getByText('1 fuente no da novedades ahora').waitFor({ state: 'detached' });
  news = false;

  // Three days failing: the source is turned off, said once, left out everywhere and can be tested or uninstalled.
  const retire = (days, more = {}) => page.evaluate(([days, more]) => {
    const s = 'https://suwayomi.fixture.invalid', now = Date.now();
    localStorage.setItem('ohara.source-health.1:' + s, JSON.stringify({ 5: { at: now, message: 'x', times: 2, name: 'Uno' } }));
    localStorage.setItem('ohara.retired-sources.1:' + s, JSON.stringify({ days: { 5: { name: 'Uno', since: now - 2 * 86400000, dates: days } }, ...more }));
  }, [days, more]);
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('ohara.retired-sources.1:https://suwayomi.fixture.invalid')));
  await page.goto(origin + '/settings/stats'); await forget();
  // Without connection on the server no source is to blame.
  dead = '5'; cut = true; asked = 0;
  await retire(['a', 'b']);
  await page.goto(origin + '/');
  await until(() => asked >= 3, 'The suspect was not checked'); await delay(500);
  expect(!Object.keys((await state()).off || {}).length, 'A source was turned off while the server had no connection');
  cut = false;
  // An empty site gives no error, and the weekly check notices it all the same.
  await page.goto(origin + '/settings/stats');
  await page.evaluate(() => { for (const k of ['source-health.1:', 'retired-sources.1:']) localStorage.removeItem('ohara.' + k + 'https://suwayomi.fixture.invalid'); });
  await page.goto(origin + '/');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('ohara.retired-sources.1:https://suwayomi.fixture.invalid') || '{}').days?.['5']?.dates.length === 1, null, { timeout: 20000 });
  expect(!(await state()).days['6'], 'A working source got a strike');
  await page.goto(origin + '/settings/stats'); await retire(['a', 'b']);
  await page.goto(origin + '/');
  await page.getByText('Uno se ha desactivado').waitFor({ timeout: 20000 });
  await shot('desactivada');
  await page.getByText('Uno se ha desactivado').click();
  await page.getByText('Desactivadas (1)').waitFor();
  await page.getByText('responde, pero sin ninguna obra').waitFor();
  await shot('desactivadas');
  await page.getByRole('button', { name: 'Probar ahora' }).click();
  await page.getByText('Sigue sin funcionar').waitFor();
  await page.goto(origin + '/');
  await page.getByRole('link', { name: 'Explorar' }).last().waitFor();
  expect(!await page.getByText('se ha desactivado').count(), 'The notice is repeated');
  await page.goto(origin + '/?view=explore');
  await page.locator('.source-quick').getByText('Dos').waitFor();
  expect(!await page.locator('.source-quick').getByText('Uno').count(), 'A source that is off is still offered');
  // Its library titles still open.
  await page.goto(origin + '/?view=explore&sourceId=5&mangaId=8');
  await page.locator('.chapter-open').first().waitFor();
  await page.goto(origin + '/?view=explore&tab=sources');
  await page.locator('.retired-sources').getByRole('button', { name: 'Desinstalar' }).click();
  await page.getByText('Tienes 1 obra de esta fuente').waitFor();
  await shot('desinstalar');
  await page.getByRole('button', { name: 'Cerrar' }).last().click();
  expect(!gone, 'Uninstalled before confirming');
  dead = 'x';
  await page.getByRole('button', { name: 'Probar ahora' }).click();
  await page.getByText('Uno funciona y vuelve a estar activa').waitFor();
  // After a month the offer, and only the confirmation removes it.
  await page.evaluate(() => localStorage.setItem('ohara.retired-sources.1:https://suwayomi.fixture.invalid', JSON.stringify({ off: { 5: { name: 'Uno', reason: 'PKIX', told: true, since: Date.now() - 40 * 86400000, checked: Date.now() } } })));
  await page.goto(origin + '/');
  await page.getByText('Uno lleva un mes sin funcionar').click();
  await page.locator('.retired-sources').getByRole('button', { name: 'Desinstalar' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.locator('.retired-sources').waitFor({ state: 'detached' });
  expect(gone && !Object.keys((await state()).off).length, 'The uninstalled source left something behind');
  dead = ''; gone = false;
  await page.evaluate(() => localStorage.removeItem('ohara.retired-sources.1:https://suwayomi.fixture.invalid'));

  // The same work from two sources becomes one, and only when asked.
  await page.goto(origin + '/settings/stats'); await forget(); twin = true; actions.length = 0;
  await page.goto(origin + '/?view=library');
  await page.getByRole('link', { name: 'Obras repetidas' }).click();
  await page.getByText('Capítulos: 5 · leídos: 2').waitFor();
  expect(!actions.length && !left.length, 'Merged before being asked');
  await page.getByRole('radio').nth(1).check();
  await page.getByText('se leerán desde Dos').waitFor();
  await shot('repetidas');
  await page.getByRole('button', { name: 'Quedarme con Uno' }).click();
  await page.getByText('unida en Uno').waitFor();
  expect(actions.some(a => a.action === 'chapters.update' && a.input.patch.isRead && JSON.stringify(a.input.ids) === '[1,2]'), 'What was read in the other copy is lost: ' + JSON.stringify(actions));
  expect(actions.some(a => a.action === 'manga.loan' && a.input.mangaId === 8 && JSON.parse(a.input.value).mangaId === 30), 'The other copy does not complete the list');
  expect(left.length === 1 && left[0].mangaId === 30 && left[0].inLibrary === false, 'The wrong copy left the library: ' + JSON.stringify(left));
  twin = false;
  if (errors.length) throw Error(errors.join('\n'));
  console.log('Library flow passed');
} finally { await browser?.close(); server.kill(); }
