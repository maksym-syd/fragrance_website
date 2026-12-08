// Per-keystroke cost of searchCatalog on a catalog file: warm-up, then median and worst of N.
//   npx tsx scripts/study/bench-search.ts public/catalog/catalog-*.json [other.json ...]
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { decodeCatalog, searchCatalog, type CatalogFile } from '../../src/lib/catalog';

const QUERIES = ['a', 'e', 'th', 'sau', 'terre d', 'hermes', 'zzzzzz', 'chanel n', 'maison francis k', 'oud', 'x', 'lost ch'];
for (const path of process.argv.slice(2)) {
  const c = decodeCatalog(JSON.parse(readFileSync(path, 'utf8')) as CatalogFile);
  for (let i = 0; i < 20; i++) for (const q of QUERIES) searchCatalog(c, q); // warm up the JIT
  const per: Array<[string, number]> = [];
  for (const q of QUERIES) {
    const times: number[] = [];
    for (let i = 0; i < 31; i++) {
      const t0 = performance.now();
      searchCatalog(c, q);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    per.push([q, times[15]]);
  }
  const med = per.map(([, t]) => t).sort((a, b) => a - b);
  console.log(`${path}: ${c.entries.length} entries; median query ${med[Math.floor(med.length / 2)].toFixed(2)} ms, slowest ${per.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([q, t]) => `"${q}" ${t.toFixed(2)} ms`).join(', ')}`);
}
