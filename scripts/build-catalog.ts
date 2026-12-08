// Builds the static reference catalog and the Fragrantica perfume table (all inputs kept out of git).
//   npm run build-catalog -- /path/to/parfumo.csv /path/to/perfumes.csv /path/to/perfumes.jsonl
// Parfumo: the TidyTuesday CSV (CSV_URL). Fragrantica: the Kaggle dataset (CC BY-NC-SA 4.0).
// Writes public/catalog/ (catalog-<hash>.json, table-core-<hash>.json,
// table-composition-<hash>.json, LICENSE.md), src/lib/catalog-manifest.ts,
// src/lib/profiles-manifest.ts, docs/accord-mapping.md, docs/note-mapping.md and
// docs/fragrantica-links.md. File names
// change with their content, so the files can be cached forever. Same inputs, same bytes out.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { SOURCE } from './lib/fragrantica';
import { accordMappingMarkdown, fragranticaOnlyRows, linkReviewMarkdown, noteMappingMarkdown, popScale } from './lib/fragrantica-catalog';
import { encodeTable, readSimilar, readTableRows, SIMILAR_DEFAULTS } from './lib/fragrantica-table';
import { linkCatalog } from './lib/link';
import { cleanRows, CSV_URL, dedupeRows, encodeCatalog, isUseful, popularity } from './lib/parfumo';

const OUT_DIR = 'public/catalog';
const CATALOG_MANIFEST = 'src/lib/catalog-manifest.ts';
const PROFILES_MANIFEST = 'src/lib/profiles-manifest.ts';
const OVERRIDES = 'scripts/data/fragrantica-overrides.json';
// Source dates. Fixed, so that rebuilding unchanged data gives identical files.
const PARFUMO_DATE = '2024-12-10';
const FRAGRANTICA_DATE = '2026-09-20';
/** Table: perfumes with at least this many votes (and a voted note). */
const TABLE_MIN_VOTES = 20;
/** Catalog: Fragrantica-only perfumes with at least this many votes. */
const CATALOG_MIN_VOTES = 100;

const LICENSE = `# License of the files in this folder

\`catalog-*.json\` combines two sources:

- the [Parfumo dataset](${CSV_URL}) published by TidyTuesday (2024-12-10), and
- the [Fragrantica Perfumes](${SOURCE.url}) dataset on Kaggle by Le Decanteur, licensed under
  [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): the Fragrantica ids
  (\`fid\`) and every entry marked as Fragrantica-only (\`src\` = 1).

\`table-core-*.json\` and \`table-composition-*.json\` are derived from the Fragrantica dataset only.

Because they contain CC BY-NC-SA 4.0 data, **these data files are under CC BY-NC-SA 4.0**
(attribution, non-commercial, share-alike). Changes made: perfumes with fewer than
${TABLE_MIN_VOTES} votes (table) or ${CATALOG_MIN_VOTES} votes (Fragrantica-only catalog entries) or no
voted notes were removed; fields were selected, re-encoded as integers and dictionaries,
rounded (shares and accord strengths to steps of 5), and Fragrantica accords and note names were
mapped to the catalog's names for catalog entries (docs/accord-mapping.md, docs/note-mapping.md). Built by
\`scripts/build-catalog.ts\`.

The application code of this repository is under the MIT license (see \`/LICENSE\`). These data
files are not.
`;

const hashName = (prefix: string, body: string) => `${prefix}-${createHash('sha256').update(body).digest('hex').slice(0, 10)}.json`;
const sizes = (body: string) => `${(Buffer.byteLength(body) / 1e6).toFixed(2)} MB raw, ${(gzipSync(body, { level: 9 }).length / 1e6).toFixed(2)} MB gzipped`;

async function main() {
  const [parfumoPath, csvPath, jsonlPath] = process.argv.slice(2);
  if (!parfumoPath || !csvPath || !jsonlPath) {
    console.error(`Usage: npm run build-catalog -- parfumo.csv perfumes.csv perfumes.jsonl\nParfumo: ${CSV_URL}\nFragrantica: ${SOURCE.url}`);
    process.exit(1);
  }

  // Parfumo rows, as before.
  const { rows: parfumoRows, stats: parfumoStats } = cleanRows(readFileSync(parfumoPath, 'utf8'));
  const useful = parfumoRows.filter(isUseful);
  const kept = dedupeRows(useful);

  // Fragrantica table.
  const { rows: table, targets, stats: tableStats } = readTableRows(readFileSync(csvPath, 'utf8'), TABLE_MIN_VOTES);
  const similar = await readSimilar(jsonlPath, new Set(table.map((t) => t.id)), SIMILAR_DEFAULTS);
  const { core, comp } = encodeTable(table, similar, { generated: FRAGRANTICA_DATE, minVotes: TABLE_MIN_VOTES, similar: SIMILAR_DEFAULTS });

  // Links. Sorted the way encodeCatalog sorts, so ties resolve the same way every build.
  kept.sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name) || (a.year ?? 0) - (b.year ?? 0) || String(a.concentration).localeCompare(String(b.concentration)));
  const overrides = JSON.parse(readFileSync(OVERRIDES, 'utf8')).links as Record<string, number | null>;
  const { links, houses, stats: linkStats } = linkCatalog(kept, targets, overrides);
  kept.forEach((r, i) => (r.fid = links[i].fid));
  const votesById = new Map(targets.map((t) => [t.id, t.votes]));
  const scale = popScale(kept, links, votesById);
  const linkedIds = new Set(links.flatMap((l) => (l.fid ? [l.fid] : [])));
  const only = fragranticaOnlyRows(table, kept, linkedIds, houses, scale, CATALOG_MIN_VOTES);
  const catalog = encodeCatalog([...kept, ...only.rows], FRAGRANTICA_DATE);

  // Write.
  const catalogBody = JSON.stringify(catalog);
  const coreBody = JSON.stringify(core);
  const compBody = JSON.stringify(comp);
  const files = { catalog: hashName('catalog', catalogBody), core: hashName('table-core', coreBody), composition: hashName('table-composition', compBody) };
  mkdirSync(OUT_DIR, { recursive: true });
  for (const old of readdirSync(OUT_DIR)) if (/^(catalog|table-core|table-composition)-.*\.json$/.test(old)) rmSync(join(OUT_DIR, old));
  writeFileSync(join(OUT_DIR, files.catalog), catalogBody);
  writeFileSync(join(OUT_DIR, files.core), coreBody);
  writeFileSync(join(OUT_DIR, files.composition), compBody);
  writeFileSync(join(OUT_DIR, 'LICENSE.md'), LICENSE);
  writeFileSync(CATALOG_MANIFEST, `// Generated by scripts/build-catalog.ts. Do not edit.\nexport const CATALOG_FILE = '${files.catalog}';\n`);
  writeFileSync(
    PROFILES_MANIFEST,
    `// Generated by scripts/build-catalog.ts. Do not edit.\nexport const PROFILE_FILES: { core: string; composition: string } | null = {\n  core: '${files.core}',\n  composition: '${files.composition}',\n};\n`,
  );
  writeFileSync('docs/accord-mapping.md', accordMappingMarkdown(table));
  writeFileSync('docs/note-mapping.md', noteMappingMarkdown({ table, parfumo: kept, only: only.rows }));
  const stats = { ...linkStats, 'Fragrantica-only entries added': only.stats.added };
  writeFileSync(
    'docs/fragrantica-links.md',
    linkReviewMarkdown({ entries: kept.map((r) => ({ ...r, pop: popularity(r) })), links, targets: new Map(targets.map((t) => [t.id, t])), stats, top: 1000 }),
  );

  // Optional: every link with its stage, for hand review (scripts/study/). Not part of the output.
  if (process.env.LINKS_DEBUG) {
    writeFileSync(process.env.LINKS_DEBUG, JSON.stringify(kept.map((r, i) => ({ name: r.name, brand: r.brand, year: r.year, conc: r.concentration, pop: popularity(r), ...links[i] }))));
  }

  console.log('parfumo', parfumoStats, `no data to offer: ${parfumoRows.length - useful.length}, duplicates: ${useful.length - kept.length}`);
  console.log('fragrantica', tableStats, `similar for ${similar.size} perfumes`);
  console.log('links', linkStats, `pop scale ${scale}`);
  console.log('fragrantica-only', only.stats);
  console.log(`catalog entries: ${catalog.name.length} (${kept.length} Parfumo, ${only.rows.length} Fragrantica-only)`);
  console.log(`${files.catalog}: ${sizes(catalogBody)}`);
  console.log(`${files.core}: ${sizes(coreBody)}`);
  console.log(`${files.composition}: ${sizes(compBody)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
