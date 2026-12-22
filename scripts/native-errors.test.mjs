import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('every native Spanish error has an English translation', async () => {
  const native = await readFile(new URL('../src/services/native.ts', import.meta.url), 'utf8');
  const missing = [];
  for (const file of ['../crates/suwayomi-client/src/lib.rs', '../src-tauri/src/lib.rs']) {
    const source = (await readFile(new URL(file, import.meta.url), 'utf8')).split('#[cfg(test)]')[0];
    for (const [, message] of source.matchAll(/(?:Err\(|ok_or\(|map_err\(\|_\| )"([^"{}]*[a-záéíóú] [^"{}]*)"/g))
      if (!native.includes(`"${message}":`) && message !== 'Invalid image') missing.push(message);
  }
  assert.deepEqual(missing, []);
});
