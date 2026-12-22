import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/services/catalog/search.ts", import.meta.url), "utf8");
const compiled = ts.transpile(source, { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 });
const { scanCatalogPages, searchSourcesSerial } = await import("data:text/javascript;base64," + Buffer.from(compiled).toString("base64"));

test("catalog pagination is sequential and scans through the final page", async () => {
  const calls = [];
  let active = 0;
  let peak = 0;
  const pages = [[{ title: "Other" }, { title: "Blue Lock" }], [{ title: "Blue Lock 2" }]];
  const matches = await scanCatalogPages("blue lock", {
    pageSize: 2,
    fetchPage: async page => {
      active += 1; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 1));
      active -= 1; calls.push(page); return pages[page - 1] || [];
    },
    readItems: value => value,
    matches: (item, query) => item.title.toLocaleLowerCase().includes(query),
  });
  assert.deepEqual(calls, [1, 2]);
  assert.equal(peak, 1);
  assert.deepEqual(matches.map(item => item.title), ["Blue Lock", "Blue Lock 2"]);
});

test("catalog scanner rejects invalid page size and skips blank searches", async () => {
  let calls = 0;
  assert.deepEqual(await scanCatalogPages("  ", {
    fetchPage: async () => { calls += 1; return []; },
    readItems: value => value,
    matches: () => true,
  }), []);
  await assert.rejects(scanCatalogPages("x", {
    pageSize: 0,
    fetchPage: async () => { calls += 1; return []; },
    readItems: value => value,
    matches: () => true,
  }), /Invalid page size/);
  assert.equal(calls, 0);
});

test("progress callback receives matching records as each page completes", async () => {
  const progress = [];
  await scanCatalogPages("a", {
    pageSize: 2,
    fetchPage: async page => page === 1 ? [{ title: "a" }, { title: "b" }] : [{ title: "aa" }],
    readItems: value => value,
    matches: (item, query) => item.title.includes(query),
    onPage: (page, items) => progress.push([page, items.map(item => item.title)]),
  });
  assert.deepEqual(progress, [[1, ["a"]], [2, ["aa"]]]);
});

test("Suwayomi sources are limited to four and queried one at a time", async () => {
  let active = 0;
  let peak = 0;
  const results = [];
  await searchSourcesSerial([1, 2, 3, 4, 5, 6], async source => {
    active += 1; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active -= 1;
    if (source === 2) throw new Error("source unavailable");
    return "result-" + source;
  }, {
    onResult: (source, _index, _total, result) => results.push([source, result]),
  });
  assert.equal(peak, 1);
  assert.deepEqual(results.map(([source]) => source), [1, 3, 4]);
});
