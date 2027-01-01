import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/reader/chapters.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { adjacentChapter } = await import('data:text/javascript,' + encodeURIComponent(outputText));
const c = (id, number, group = '') => ({ id, title: id, number, group });

test('goes forward and back, and stops at both ends', () => {
  const list = [c('a', 1), c('b', 1.5), c('c', 2)];
  assert.equal(adjacentChapter(list, 'a', 1).id, 'b');
  assert.equal(adjacentChapter(list, 'c', -1).id, 'b');
  assert.equal(adjacentChapter(list, 'c', 1), undefined);
  assert.equal(adjacentChapter(list, 'a', -1), undefined);
  assert.equal(adjacentChapter(list, 'missing', 1), undefined);
  assert.equal(adjacentChapter(undefined, 'a', 1), undefined);
});
test('does not repeat a chapter published by two groups and keeps the group', () => {
  const list = [c('1x', 1, 'x'), c('1y', 1, 'y'), c('2x', 2, 'x'), c('2y', 2, 'y'), c('3x', 3, 'x')];
  assert.equal(adjacentChapter(list, '1x', 1).id, '2x');
  assert.equal(adjacentChapter(list, '1y', 1).id, '2y');
  assert.equal(adjacentChapter(list, '2y', 1).id, '3x');
  assert.equal(adjacentChapter(list, '2x', -1).id, '1x');
});
test('unnumbered chapters and parts of the same group are never skipped', () => {
  const list = [c('a', -1), c('b', -1), c('c', 5, 'x'), c('d', 5, 'x')];
  assert.equal(adjacentChapter(list, 'a', 1).id, 'b');
  assert.equal(adjacentChapter(list, 'b', 1).id, 'c');
  assert.equal(adjacentChapter(list, 'c', 1).id, 'd');
});
test('offline lists without numbers go in order', () => {
  const list = [{ id: 'a', title: '1' }, { id: 'b', title: '2' }];
  assert.equal(adjacentChapter(list, 'a', 1).id, 'b');
});
