import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/services/offline/pacing.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { pauseAfter, PACES } = await import('data:text/javascript,' + encodeURIComponent(outputText));

test('downloads rest after every group of five chapters, longer when careful', () => {
  for (const pace of [PACES.normal, PACES.careful]) {
    assert.equal(pauseAfter(0, pace), 0);
    assert.equal(pauseAfter(1, pace), pace.chapterPause);
    assert.equal(pauseAfter(5, pace), pace.groupPause);
    assert.equal(pauseAfter(100, pace), pace.groupPause);
  }
  assert.ok(PACES.careful.groupPause > PACES.normal.groupPause);
  assert.equal(PACES.careful.pagesAtOnce, 1);
});
