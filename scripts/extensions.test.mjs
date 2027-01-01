import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = (await readFile(new URL('../src/services/suwayomi/extensions.ts', import.meta.url), 'utf8'))
  .replace(/import \{ tr \} from ['"]@\/i18n['"];/, 'const tr = (es: string) => es;');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { operate, storeUrl } = await import('data:text/javascript,' + encodeURIComponent(outputText));

const old = { pkgName: 'x', name: 'X', versionName: '1.0', isInstalled: true, hasUpdate: true };
function server({ needsRefresh = 0, gone = false, denied = false } = {}) {
  const calls = [];
  let row = { ...old };
  return { calls, client: {
    extensions: async action => {
      calls.push(action);
      if (action === 'refresh') { needsRefresh = 0; return; }
      if (denied) throw Error('Tu cuenta de Suwayomi no tiene permiso para esta operación');
      if (needsRefresh || gone) throw Error('Exception while fetching data (/updateExtension) : Extension update information for "x" missing. Refetch the extensions');
      row = { ...row, versionName: '1.1', hasUpdate: false };
    },
    graphql: async () => ({ extensions: { nodes: [row] } }),
  } };
}
test('a lost update entry is recovered by reading the catalog once', async () => {
  const { client, calls } = server({ needsRefresh: 1 });
  assert.equal((await operate(client, 'update', old)).versionName, '1.1');
  assert.deepEqual(calls, ['update', 'refresh', 'update']);
});
test('a working update does not reload the catalog', async () => {
  const { client, calls } = server();
  await operate(client, 'update', old);
  assert.deepEqual(calls, ['update']);
});
test('explains an extension that left the repositories, without looping', async () => {
  const { client, calls } = server({ gone: true });
  await assert.rejects(operate(client, 'update', old), /repositorios/);
  assert.equal(calls.length, 3);
});
test('missing permission is not retried', async () => {
  const { client, calls } = server({ denied: true });
  await assert.rejects(operate(client, 'update', old), /permiso/);
  assert.deepEqual(calls, ['update']);
});
test('repository addresses are accepted as people paste them', () => {
  const current = 'https://github.com/keiyoushi/extensions/raw/repo/index.pb';
  assert.equal(storeUrl(' ' + current + ' '), current);
  assert.equal(storeUrl('https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.min.json'), current);
  assert.equal(storeUrl('tachiyomi://add-repo?url=' + encodeURIComponent(current)), current);
  assert.equal(storeUrl('github.com/a/b/blob/repo/index.json'), 'https://github.com/a/b/raw/repo/index.json');
  assert.throws(() => storeUrl('https://github.com/a/b'), /index\.pb/);
  assert.throws(() => storeUrl(''), /válida/);
});
