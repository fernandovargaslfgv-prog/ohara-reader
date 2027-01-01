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

test('native errors reach the interface with a short, readable reason', async () => {
  const { default: ts } = await import('typescript');
  const native = (await readFile(new URL('../src/services/native.ts', import.meta.url), 'utf8'))
    .replace(/import .*@tauri-apps.*;/, 'const isTauri = () => true; const tauriInvoke: any = () => Promise.reject((globalThis as any).failure);')
    .replace(/import .*i18n.*;/, 'const tr = (es: string) => es;');
  const { outputText } = ts.transpileModule(native, { compilerOptions: { module: ts.ModuleKind.ESNext } });
  const { invoke } = await import('data:text/javascript,' + encodeURIComponent(outputText));
  for (const [raw, expected] of [
    ['Exception while fetching data (/fetchChapterPages) : Invalid user access(11302)\r\n\tat x.y', /ya no sea gratuito/],
    ['Exception while fetching data (/a) : (certificate_unknown) PKIX path building failed: x', /certificado/],
    ['Exception while fetching data (/a) : HTTP error 404\n\tat x', /^HTTP error 404$/],
    ['No se pudo conectar con Suwayomi', /^No se pudo conectar con Suwayomi$/],
  ]) {
    globalThis.failure = raw;
    await assert.rejects(invoke('x'), error => error instanceof Error && expected.test(error.message));
  }
});
