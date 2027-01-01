import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/services/suwayomi/migrate.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { migrateManga } = await import('data:text/javascript,' + encodeURIComponent(outputText));

function fake(newChapters, fail) {
  const calls = [];
  const works = {
    1: { manga: { categories: { nodes: [{ id: 0 }, { id: 4 }] } }, chapters: [
      { id: 11, chapterNumber: 1, isRead: true }, { id: 12, chapterNumber: 2, isRead: false, lastPageRead: 7, isBookmarked: true }, { id: 13, chapterNumber: -1, isRead: true }] },
    2: { manga: {}, chapters: newChapters },
  };
  return { calls, client: {
    fetchManga: async id => ({ fetchMangaAndChapters: works[id] }),
    chapterPages: async id => { calls.push(['pages', id]); throw new Error('source down'); },
    updateLibrary: async (id, on) => calls.push(['library', id, on]),
    action: async (name, input) => { if (name === fail) throw new Error('boom'); calls.push([name, input]); },
  } };
}
const target = [{ id: 21, chapterNumber: 1 }, { id: 22, chapterNumber: 2 }, { id: 23, chapterNumber: -1 }];

test('switching source copies categories and reading state by chapter number', async () => {
  const { client, calls } = fake(target);
  assert.deepEqual(await migrateManga(client, 1, 2, true), { read: 1, total: 3 });
  assert.deepEqual(calls, [['library', 2, true], ['manga.categories', { id: 2, patch: { addToCategories: [4] } }],
    ['chapters.update', { ids: [21], patch: { isRead: true } }], ['chapters.update', { ids: [22], patch: { isBookmarked: true } }],
    ['pages', 22], ['chapters.update', { ids: [22], patch: { lastPageRead: 7 } }], ['library', 1, false]]);
  const known = fake(target.map(c => ({ ...c, pageCount: 20 })));
  await migrateManga(known.client, 1, 2, true);
  assert.ok(!known.calls.some(c => c[0] === 'pages'), 'pages already known are not asked again');
});

test('the old entry is never removed when something fails or the source is empty', async () => {
  const broken = fake(target, 'chapters.update');
  await assert.rejects(migrateManga(broken.client, 1, 2, true));
  assert.ok(!broken.calls.some(c => c[1] === 1));
  const empty = fake([]);
  await assert.rejects(migrateManga(empty.client, 1, 2, true), /empty/);
  assert.equal(empty.calls.length, 0);
});
