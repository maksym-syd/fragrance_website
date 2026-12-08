// Keystroke budget for the catalog name search on the shipped catalog file: every query's median
// must fit one 16 ms frame. Opt-in (`npm run bench:catalog`, run it alone): under plain `npm test`
// the other files load the CPU and a frame budget flakes, so it is skipped there. `npm test` keeps
// the correctness check and a loose sanity bound (catalog.test.ts).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeCatalog, searchCatalog, type CatalogFile } from './catalog';
import { CATALOG_FILE } from './catalog-manifest';

describe.skipIf(!process.env.BENCH)('catalog search keystroke budget', () => {
  it('runs every query within one 16 ms frame (median of 9 after a warm-up)', () => {
    const real = decodeCatalog(JSON.parse(readFileSync(resolve(__dirname, '../../public/catalog', CATALOG_FILE), 'utf8')) as CatalogFile);
    const queries = ['a', 'e', 'th', 'sau', 'terre d', 'hermes', 'zzzzzz', 'chanel n', 'maison francis k', 'lost ch'];
    for (let i = 0; i < 3; i++) for (const q of queries) searchCatalog(real, q);
    const medians = queries.map((q) => {
      const times: number[] = [];
      for (let i = 0; i < 9; i++) {
        const start = performance.now();
        searchCatalog(real, q);
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b)[4];
    });
    console.log('catalog search median ms per query:', Object.fromEntries(queries.map((q, i) => [q, Math.round(medians[i] * 100) / 100])));
    expect(Math.max(...medians)).toBeLessThan(16);
  });
});
