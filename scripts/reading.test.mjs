import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
test.after(() => vite.close());

function page(w, h, paint, paper = 255) {
  const data = new Uint8ClampedArray(w * h * 4).fill(paper);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (paint(x, y)) data.fill(128, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return data;
}
test('margins are removed only when they are clean', async () => {
  const { contentBox } = await vite.ssrLoadModule('/src/components/reader/crop.ts');
  const box = contentBox(page(100, 200, (x, y) => x >= 10 && x < 90 && y >= 20 && y < 180), 100, 200);
  assert.ok(Math.abs(box.x - 0.09) < 0.001 && Math.abs(box.y - 0.095) < 0.001 && Math.abs(box.w - 0.82) < 0.001 && Math.abs(box.h - 0.81) < 0.001, JSON.stringify(box));
  const dark = contentBox(page(100, 200, (x, y) => x >= 10 && x < 90 && y >= 20 && y < 180, 0), 100, 200);
  assert.ok(dark, 'black borders are removed too');
  assert.equal(contentBox(page(100, 200, () => true), 100, 200), null, 'full-bleed art is untouched');
  assert.equal(contentBox(page(100, 200, () => false), 100, 200), null, 'a blank page is untouched');
  assert.equal(contentBox(page(100, 200, (x, y) => x === 50 && y === 100), 100, 200), null, 'an almost blank page is untouched');
});
test('versions compare by number', async () => {
  const { newer } = await vite.ssrLoadModule('/src/services/updates.ts');
  assert.ok(newer('v1.10.0', '1.9.9'));
  assert.ok(!newer('1.0.3', '1.0.3'));
  assert.ok(!newer('v1.0.2', '1.1.0'));
});
test('only a sign-in started here is accepted', async () => {
  const { readReturn } = await vite.ssrLoadModule('/src/services/tracking.ts');
  const back = (nonce, trackerId = 2) => 'ohara-reader://tracker-oauth?code=x&state=' + encodeURIComponent(JSON.stringify({ nonce, trackerId }));
  const pending = JSON.stringify({ nonce: 'abc', trackerId: 2, until: 1000 });
  assert.equal(readReturn(back('abc'), pending, 500), 2);
  assert.equal(readReturn(back('abc').replace('?', '#'), pending, 500), 2, 'answers in the fragment');
  assert.equal(readReturn(back('other'), pending, 500), null);
  assert.equal(readReturn(back('abc', 1), pending, 500), null);
  assert.equal(readReturn(back('abc'), pending, 1500), null, 'expired');
  assert.equal(readReturn(back('abc'), null, 500), null);
  assert.equal(readReturn('https://x.invalid/tracker-oauth', pending, 500), null);
});
test('the same work is matched strictly and adult titles stay out', async () => {
  const { sameTitle } = await vite.ssrLoadModule('/src/services/catalog/titles.ts');
  assert.ok(sameTitle('Shingeki no Kyojin!', 'shingeki no kyojin'));
  assert.ok(!sameTitle('One Piece', 'One Piece (Color)'));
  assert.ok(!sameTitle('', ''));
  const { pickSimilar } = await vite.ssrLoadModule('/src/services/catalog/similar.ts');
  const rec = (id, more) => ({ rating: 5, mediaRecommendation: { id, type: 'MANGA', isAdult: false, title: { romaji: 'R' + id }, ...more } });
  const found = [{ title: { romaji: 'Otra' }, recommendations: { nodes: [rec(9)] } }, { title: { romaji: 'X' }, synonyms: ['Mi Obra'], recommendations: { nodes: [rec(1), rec(2, { isAdult: true }), rec(3, { type: 'ANIME' }), { rating: 0, mediaRecommendation: rec(4).mediaRecommendation }] } }];
  assert.deepEqual(pickSimilar(found, 'mi obra', false).map(m => m.id), [1]);
});
test('other names come only from the very same work', async () => {
  const { namesOf, searchable } = await vite.ssrLoadModule('/src/services/catalog/titles.ts');
  const aot = { title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan', native: '進撃の巨人' }, synonyms: ['Ataque a los titanes'] };
  const other = { title: { romaji: 'Ataque a los titanes: Antes de la caída' } };
  assert.ok(namesOf([other, aot], 'Ataque a los Titanes').includes('Shingeki no Kyojin'));
  assert.deepEqual(namesOf([other], 'Ataque a los titanes'), []);
  assert.deepEqual(searchable(namesOf([aot], 'attack on titan')), ['Shingeki no Kyojin', 'Attack on Titan', 'Ataque a los titanes']);
});
test('missing chapters are found and completed without replacing any', async () => {
  const { missingRanges, rangeText, completed, goesFirst } = await vite.ssrLoadModule('/src/services/suwayomi/borrowed.ts');
  const list = (...n) => n.map(x => ({ id: x * 10, chapterNumber: x }));
  assert.deepEqual(missingRanges(list(1, 2, 3, 254, 255)), [[4, 253]]);
  assert.deepEqual(missingRanges(list(0, 1, 1.5, 2)), []);
  assert.deepEqual(missingRanges(list(3, -1)), [[1, 2]]);
  assert.equal(rangeText([[1, 2], [5, 5]]), '1–2, 5');
  const other = [1, 2, 2.5, 3, 3].map((x, i) => ({ id: 100 + i, chapterNumber: x }));
  const all = completed(list(1, 4), other, { mangaId: 9, source: 'Otra' });
  assert.deepEqual(all.map(c => c.id), [10, 40, 101, 102, 103]);
  assert.ok(all.slice(2).every(c => c.borrowed === 'Otra' && c.mangaId === 9));
  assert.deepEqual(completed(all, other, { mangaId: 9, source: 'Otra' }).length, 5, 'completing twice adds nothing');
  assert.deepEqual(completed(list(1, 2), other, { mangaId: 9, source: 'Otra' }).map(c => c.chapterNumber), [1, 2, 2.5, 3], 'newer chapters of the other source are listed too');
  const hour = 3600000, now = 100 * hour;
  assert.ok(!goesFirst({ failures: [now - hour] }, now));
  assert.ok(!goesFirst({ failures: [now - 20 * hour, now - hour] }, now));
  assert.ok(goesFirst({ failures: [now - 2 * hour, now - hour] }, now));
});
test('only the next unread chapters are saved ahead', async () => {
  const { nextChapters } = await vite.ssrLoadModule('/src/services/offline/ahead.ts');
  const options = [1, 2, 3, 4, 5].map(n => ({ id: String(n), title: '', number: n, group: '' }));
  assert.deepEqual(nextChapters(options, new Set(['3']), '1', 2), ['2', '4']);
  assert.deepEqual(nextChapters(options, new Set(), '5', 3), []);
});
test('streaks and days', async () => {
  const { summarize } = await vite.ssrLoadModule('/src/services/stats.ts');
  const now = new Date(2027, 0, 10, 9), on = (day, title = 'A', genres = ['Action']) => ({ at: new Date(2027, 0, day, 23, 30).getTime(), work: title, title, genres });
  const data = summarize([on(9), on(9), on(8, 'B', ['Action', 'Drama']), on(5), on(4), on(3), on(2), { ...on(1), at: new Date(2026, 10, 1).getTime() }], now);
  assert.equal(data.streak, 2, 'today may still be empty');
  assert.equal(data.best, 4);
  assert.equal(data.month, 7);
  assert.equal(data.days.length, 30);
  assert.deepEqual(data.days.at(-2), { day: '2027-01-09', count: 2 });
  assert.deepEqual(data.genres[0], ['Action', 7]);
  assert.deepEqual(summarize([], now).best, 0);
});
test('a widget link only opens numbered works', async () => {
  const { widgetRoute } = await vite.ssrLoadModule('/src/services/tracking.ts');
  assert.equal(widgetRoute('ohara-reader://read?manga=8&source=5&chapter=3'), '/?mangaId=8&sourceId=5&chapterId=3');
  assert.equal(widgetRoute('ohara-reader://read?manga=8&source=5&chapter='), '/?view=explore&sourceId=5&mangaId=8');
  assert.equal(widgetRoute('ohara-reader://read?manga=javascript:1&source=5'), '/');
  assert.equal(widgetRoute('ohara-reader://tracker-oauth?code=1'), '');
});
test('a genre has one name however the source writes it', async () => {
  const { genreNames } = await vite.ssrLoadModule('/src/services/workText.ts');
  assert.equal(genreNames(['accion', 'Acción', 'ACTION', 'Battle / Action']).length, 1);
  assert.equal(genreNames(['harem', 'Harem']).length, 1);
  assert.deepEqual(genreNames(['algo raro']), ['Algo raro']);
});
test('a download is still found when its source withdraws the chapter', async () => {
  const { matchSaved, savedNumber } = await vite.ssrLoadModule('/src/services/offline/saved.ts');
  assert.equal(savedNumber('86 · Cap. 12.5'), 12.5);
  assert.equal(savedNumber('Dandadan · Cap. 254'), 254);
  assert.equal(savedNumber('Obra · Prólogo'), null);
  const rows = [{ id: '900', number: 254 }, { id: '7', number: 7 }];
  const old = { chapterId: '254x', title: 'Dandadan · Cap. 254' }, own = { chapterId: '7', title: 'Dandadan · Cap. 7' };
  const found = matchSaved([old, own], rows);
  assert.equal(found.get('900'), old); assert.equal(found.get('7'), own);
  const exact = { chapterId: '900', title: 'Dandadan · Cap. 254' };
  assert.equal(matchSaved([exact, old], rows).get('900'), exact); assert.equal(matchSaved([old, exact], rows).get('900'), exact);
});
test('only the same title in the same language is a repeated work', async () => {
  const { groupRepeated, afterMerge } = await vite.ssrLoadModule('/src/services/suwayomi/duplicates.ts');
  const work = (id, title, lang) => ({ id, title, source: { name: 'F' + id, lang } });
  const list = (read, ...n) => n.map(x => ({ id: x, chapterNumber: x, isRead: read.includes(x) }));
  const chapters = new Map([['1', list([1, 2], 1, 2, 9)], ['2', list([], 1, 2, 3, 4, 5, 6, 7, 8)]]);
  const groups = groupRepeated([work(1, 'ONE PIECE', 'es'), work(2, 'One Piece', 'es-419'), work(3, 'One Piece', 'en'), work(4, 'One Piece (color)', 'es')], chapters);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].copies.map(c => c.work.id), [2, 1], 'the longest list first');
  const [long, short] = groups[0].copies;
  assert.deepEqual([afterMerge(long, [short]).filler, afterMerge(long, [short]).lost], [short, 0], 'its newer chapter is not lost');
  assert.deepEqual([afterMerge(short, [long]).filler, afterMerge(short, [long]).lost], [long, 0]);
  const sick = groupRepeated([{ ...work(1, 'One Piece', 'es'), sourceId: 'x' }, { ...work(2, 'One Piece', 'es'), sourceId: 'y' }], chapters, { y: {} })[0].copies;
  assert.deepEqual(sick.map(c => c.work.id), [1, 2], 'a source that does not answer is never the first choice');
  assert.equal(afterMerge(sick[0], [sick[1]]).filler, undefined, 'nor completes the other');
  const same = { ...long };
  assert.deepEqual(afterMerge(long, [same]), { filler: undefined, lost: 0 });
});
test('a source rests after two failures in a row, at once when it cannot work', async () => {
  const store = {}, before = [Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), Object.getOwnPropertyDescriptor(globalThis, 'navigator')];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  try {
    const { reportSource, resting, wakeSources, worthAsking } = await vite.ssrLoadModule('/src/services/suwayomi/sourceHealth.ts');
    const ids = () => worthAsking([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 's').map(x => x.id).join('');
    reportSource('s', 'a', 'HTTP 500'); assert.equal(ids(), 'bca', 'one failure only goes last');
    reportSource('s', 'a', 'HTTP 500'); assert.equal(ids(), 'bc');
    reportSource('s', 'b', 'Hostname x not verified', 'B'); assert.equal(ids(), 'c'); assert.equal(resting('s').b.name, 'B');
    reportSource('s', 'c', 'No se pudo conectar con Suwayomi'); assert.equal(ids(), 'c', 'the server being down is nobody else\'s fault');
    reportSource('s', 'a'); assert.equal(ids(), 'ac');
    wakeSources('s'); assert.equal(ids(), 'abc');
  } finally { ['localStorage', 'navigator'].forEach((k, i) => before[i] ? Object.defineProperty(globalThis, k, before[i]) : delete globalThis[k]); }
});
test('a source is retired on the third day it fails and comes back when it works', async () => {
  const store = {}, real = Date.now, before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } });
  try {
    const { strike, works, offSources, readRetired, retiredNotice, dismissNotice, forget, whyOff } = await vite.ssrLoadModule('/src/services/suwayomi/retired.ts');
    strike('s', 'a', 'A', 'HTTP 500'); strike('s', 'a', 'A', 'HTTP 500');
    assert.equal(readRetired('s').days.a.dates.length, 1, 'several failures in a day are one strike');
    const days = dates => { store[Object.keys(store)[0]] = JSON.stringify({ days: { a: { name: 'A', since: real() - 2 * 86400000, dates } } }); };
    days(['x']); strike('s', 'a', 'A', 'HTTP 500'); assert.deepEqual(offSources('s'), {});
    days(['x', 'y']); works('s', 'a'); strike('s', 'a', 'A', 'HTTP 500'); assert.deepEqual(offSources('s'), {}, 'working once starts over');
    days(['x', 'y']); strike('s', 'a', 'A', 'HTTP 500'); assert.equal(offSources('s').a.reason, 'HTTP 500');
    assert.deepEqual(retiredNotice('s'), { kind: 'off', names: ['A'] });
    dismissNotice('s', 'off'); assert.equal(retiredNotice('s'), null);
    Date.now = () => real() + 31 * 86400000;
    assert.equal(retiredNotice('s').kind, 'old'); dismissNotice('s', 'old'); assert.equal(retiredNotice('s'), null);
    Date.now = real;
    works('s', 'a'); assert.deepEqual(offSources('s'), {}); assert.deepEqual(retiredNotice('s'), { kind: 'back', names: ['A'] });
    dismissNotice('s', 'back');
    days(['x', 'y']); strike('s', 'a', 'A', 'e'); forget('s', id => id === 'a'); assert.deepEqual(offSources('s'), {});
    assert.notEqual(whyOff('PKIX path building failed'), whyOff('empty'));
  } finally { Date.now = real; if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage; }
});
