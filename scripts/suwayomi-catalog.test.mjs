import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../src/services/catalog/suwayomi.ts", import.meta.url), "utf8");
const compiled = ts.transpile(source, { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 });
const catalog = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));
function memoryStorage() { const values = new Map(); globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }; return values; }
test("Suwayomi references are scoped by server and source", () => {
  const server = "https://reader.example/base";
  const ref = { provider: "suwayomi", serverId: server, sourceId: "source:5", itemId: "manga/12" };
  const key = catalog.providerRefKey(ref);
  assert.deepEqual(catalog.parseSuwayomiProviderRefKey(key, server), { sourceId: "source:5", itemId: "manga/12" });
  assert.equal(catalog.parseSuwayomiProviderRefKey(key, "https://other.example"), null);
  assert.equal(catalog.parseSuwayomiProviderRefKey("suwayomi:%E0%A4%A:5:9", server), null);
  assert.equal(catalog.parseSuwayomiProviderRefKey("other:server:5:9", server), null);
});
test("catalog state is isolated by account scope", () => {
  memoryStorage();
  const state = catalog.newCatalogState(); state.favorites = ["fav-1"];
  catalog.saveCatalogState("server-a:user-a", state);
  assert.deepEqual(catalog.loadCatalogState("server-a:user-a").favorites, ["fav-1"]);
  assert.deepEqual(catalog.loadCatalogState("server-a:user-b").favorites, []);
});
test("updating favorites preserves unknown stored catalog fields without interpreting them", () => {
  const values = memoryStorage();
  const key = "ohara.unified-catalog.v1:server-a:user-a";
  values.set(key, JSON.stringify({ version: 1, favorites: [], associations: [{ opaque: "kept" }], rejectedPairs: ["opaque"], preferredOrigins: { opaque: "kept" } }));
  const state = catalog.loadCatalogState("server-a:user-a"); state.favorites.push("suwayomi:server-a:source:12");
  catalog.saveCatalogState("server-a:user-a", state);
  const persisted = JSON.parse(values.get(key));
  assert.deepEqual(persisted.associations, [{ opaque: "kept" }]);
  assert.deepEqual(persisted.rejectedPairs, ["opaque"]);
  assert.deepEqual(persisted.preferredOrigins, { opaque: "kept" });
  assert.deepEqual(persisted.favorites, ["suwayomi:server-a:source:12"]);
});
test("Suwayomi records retain their provider and source identifiers", () => {
  const normalized = catalog.normalizeSuwayomiRecord({ id: "server-1" }, { id: 17, sourceId: 5, title: "Series" });
  assert.deepEqual(normalized.ref, { provider: "suwayomi", serverId: "server-1", sourceId: "5", itemId: "17" });
});
