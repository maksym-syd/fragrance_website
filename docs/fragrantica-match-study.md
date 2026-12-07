# Fragrantica match study (catalog → Fragrantica ids)

Read-only feasibility study, 2026-12-07. Inputs: `public/catalog/catalog-7c6eb96f6c.json`
(42,338 entries from the TidyTuesday Parfumo CSV) and the Fragrantica Kaggle dump
(`perfumes.csv`, 140,228 rows; `perfumes.jsonl` for `reminds_me_of`). Nothing touched Supabase.
The dataset is CC BY-NC-SA, so anything we ship from it must stay non-commercial and carry attribution.

Scripts (throwaway, `python3 -I`, stdlib only):

| Script | What it does |
|---|---|
| `scripts/study/match.py CATALOG CSV OUT.json` | The matcher; prints the summary below (~90 s) |
| `scripts/study/inspect_matches.py CATALOG CSV OUT.json MODE [N] [SEED]` | Random samples for hand review (`fuzzy`, `normalised`, `ambiguous`, `unmatched`, `*-top`, `collisions`, `brands`) |
| `scripts/study/coverage.py CATALOG CSV JSONL OUT.json` | Size estimate, `reminds_me_of` coverage, vote tie-break |

## TL;DR

- **About 91% of the 1,000 most popular catalog entries link to a Fragrantica id. Across the whole catalog it's 70%.** Fuzzy matching adds only 3.6 points of that. Nearly all of it is exact or rule-based normalisation.
- I hand-checked 40 random fuzzy matches: **37 are correct and 3 are doubtful**. A 25-entry sample of normalised matches was all correct.
- Shipping notes and accords for every matched perfume costs **3.05 MB raw / 1.01 MB gzipped**. That's the same size as today's catalog file. Covering only the popular 1,000 costs 40 KB gzipped.
- `reminds_me_of` is thin. **43% of popular perfumes have ≥3 well-voted entries**, and only 19% have ≥3 that also exist in our catalog. Outside the popular set it's 4%.
- Recommendation: run the matcher **at catalog build time** and add a `fid` column to `CatalogFile`. Ship notes and accords as a separate lazy static file. No database change.
- Surprise: **the catalog has lost leading numbers from perfume names**. "1 Million" shows as "Million" and "24, Faubourg" as ", Faubourg". Only 7 of 42,338 names start with a digit. This is a user-visible bug in the app today, separate from this study.

## 1. Match rate

### Method (in the order the stages run; the first stage with candidates wins)

The two sides store names differently. In the catalog, the concentration has been moved out of the name into its own `conc` field: "Sauvage" + EDP. Fragrantica keeps it in the name ("Sauvage Eau de Parfum"), and it's usually a separate page with its own notes.

1. **Brand mapping** (1,462 catalog brands). `fold(canonicalHouse())` equality matches 979 brands. Dropping generic words ("Parfums", "Perfumes", "London", "Paris", "Milano"…) matches 98. A unique token-subset match covers another 85 ("Maison Margiela" ~ "Maison Martin Margiela", "Féraud" ~ "Louis Feraud", "Michalsky" ~ "Michael Michalsky"). Exact-name overlap maps 28 more ("Paco Rabanne" → "Rabanne", "Kilian" → "By Kilian", "Roja Parfums" → "Roja Dove"). **222 brands (2,412 entries) don't exist on Fragrantica.**
2. **Exact**: the folded name is equal within the brand. When the catalog entry has a concentration, the concentration-suffixed name is tried first ("Sauvage" + EDP → "Sauvage Eau de Parfum"), then the bare name.
3. **Normalised**: rule-based, and every rule is deterministic:
   - spacing and punctuation squashed;
   - leading numbers that were lost are restored on the Fragrantica side ("1 Million" ↔ "Million");
   - Parfumo line prefixes dropped ("Replica - Jazz Club" → "Jazz Club", "Art Collection - Contessa");
   - subtitles dropped ("Black Phantom - Memento Mori");
   - `a / b` alternates use the first name;
   - the brand is stripped from the name ("Nautica Voyage", "K by Dolce & Gabbana");
   - a year tag is stripped ("Dolce&Gabbana pour Homme (1994)");
   - a concentration tail is stripped, but only if it doesn't contradict the catalog's concentration;
   - gender phrases are folded to m/f ("Ambassador for Men" = "Ambassador Men", "Ciel Woman" = "Ciel Pour Femme").
4. **Fuzzy**: `difflib` ratio within the brand, run on the normalised words, with a threshold of 0.88 and a 0.05 lead over the runner-up. The year adds +0.05 when it agrees and −0.1 when it's more than 1 year off. A concentration conflict costs −0.1. Word-set containment only counts when the extra words are noise (m/f, "edition", "no") or when the Fragrantica name has a line prefix ("Acqua di Parma Blu Mediterraneo Arancia di Capri"). Extra flanker words never count, so "Saffron" can't take "Saffron Hamra".
5. **One-to-one guard**: if an exact match of a *different* name already owns that Fragrantica id, a fuzzy hit on the same id is demoted to unmatched. In practice this is a flanker Fragrantica doesn't list (94 cases).
6. **Tie-break** in every stage: same year, then year ±1, then the concentration word in the Fragrantica name. If a tie remains, the entry is **ambiguous**.

### Results

| Slice | Exact | Normalised | Fuzzy | Ambiguous | Unmatched | **Linked** |
|---|---|---|---|---|---|---|
| All 42,338 | 23,957 (56.6%) | 4,011 (9.5%) | 1,521 (3.6%) | 878 (2.1%) | 11,971 (28.3%) | **29,489 (69.7%)** |
| Top 1,000 by `pop` | 772 (77.2%) | 105 (10.5%) | 36 (3.6%) | 9 (0.9%) | 78 (7.8%) | **913 (91.3%)** |
| Top 200 by `pop` | 147 | 19 | 10 | 4 | 20 | **176 (88%)** |

- The 29,489 linked entries point at **27,312 distinct Fragrantica ids**. Some catalog entries share an id, mostly because the catalog has separate EDT, EDP and Parfum rows that Fragrantica keeps on one page (e.g. Fragonard *Miranda* EDT and Parfum). There are also catalog near-duplicates that differ only in year. For a notes profile that's harmless.
- **2,605 links (59 of them in the top 1,000) have a year gap of more than 2.** In a sample of 20 popular ones, most are data disagreements for the same perfume: Guerlain *Vetiver* 1959 vs 2000, Tom Ford *Neroli Portofino* 2007 vs 2011. About 3 are the wrong edition: *Dior Homme* 2020 → the 2011 page, *Dior Homme Sport* 2021 → 2008, *Gaultier²* 2005 → 2022. Keep these flagged for review instead of trusting them blindly.
- The "popular" list uses Parfumo's `pop`, which has oddities: *The Royal* by "ann fragrance" (pop 1,535) and *Dynamic Style* by Aldi are in it. Most of the top-200 misses are brands like these, which Fragrantica doesn't carry. Perfumes friends actually rank are likely to match *better* than the top-1,000 figure.

## 2. Precision (hand-checked)

**Fuzzy, 40 random matches** (`inspect_matches.py … fuzzy 40 2027`): 37 correct, 3 doubtful.

| Catalog | Fragrantica | Verdict |
|---|---|---|
| Persia · Swiss Arabian · ? | Persian · 2019 | Probably a different perfume (one-letter difference, no year to confirm) |
| Beverly Hills Polo Club Classic for Men · 2007 | Classic · year unknown | Unsure; it could be the women's "Classic" |
| Power of Seduction Intense Ice · Banderas · 2019 | Power of Seduction Itense Ice · 2024 | Name is right (Fragrantica typo), year is 5 years off; unsure |

An earlier iteration's sample also had *Hollywood* (Playboy, 2009) → *Press To Play Hollywood* (2008), which is doubtful.

Correct examples that show what fuzzy buys:
- Montale *Aoud Roses Petals* → *Aoud Rose Petals*
- Dior *Élixir Précieux - Oud* → *Oud Elixir Precieux*
- Hermetica *Patchoulight* → *Patchoulilight*
- Jaguar *Mark II* → *Jaguar Marc II*
- Mugler *Violette Angel* → *Angel Garden Of Stars - Violette Angel*
- d'Orsay *O.W. C'est toujours agréable…* → *C'est Toujours Agréable… O.W.*

**Estimated fuzzy precision is about 92–95%.** For anything user-visible, fuzzy links should go through a reviewed allowlist, or require year agreement.

**Normalised, 25 random**: all correct. Examples: *Muse de* → *Muse de Rochas*, *Voyage* → *Nautica Voyage*, *Art Nouveau Collection - Oriental Enigma* → *Oriental Enigma*.

**Brand mapping by name overlap** is the weakest rule. In an earlier, looser run it produced *Maison de Senteurs* → *L'Occitane*, *Natural Wisdom* → *Al Jazeera Perfumes* and *River Island* → *Mith*. The 28 brands it maps now should be reviewed by hand; it's a 5-minute job. The other brand rules looked clean.

## 3. Why entries fail, and the rule that would fix each

| Cause | Example | Fix |
|---|---|---|
| Brand missing on Fragrantica (2,412 entries, 222 brands) | ann fragrance *The Royal*, Al Battash, Aldi, Craftoud, Chiseled Face | None. Accept it; these are mostly indie or supermarket brands |
| Perfume missing on Fragrantica, or named completely differently | Nabeel *Jannet El Firdaus*, Viali *Fleur Fatale* | None |
| Leading number lost upstream | "Million", ", Faubourg", ":00 PM Friday Night", "° for Men" | Already handled here. Fixing the catalog itself is better (see Surprises) |
| Parfumo line prefix vs Fragrantica brand-and-line prefix | *Replica - Jazz Club* ↔ *Jazz Club*; *Arancia di Capri* ↔ *Acqua di Parma Blu Mediterraneo Arancia di Capri* | Handled: line-prefix strip plus a suffix rule |
| Concentration only on one side | Chanel *Beige* EDT (2008), but Fragrantica only has *Beige Eau de Parfum* (2016); Jo Malone *Tangy Rhubarb* ↔ *Tangy Rhubarb Cologne* | Keep refusing EDT↔EDP. Treat "Cologne" as a concentration tail for colognes-only houses (Jo Malone, 4711, Acqua di Parma *Colonia*) |
| Duplicate pages on Fragrantica (same name, brand and year) | *Pink Chiffon* (Bath & Body Works) ×2, *Gianfranco Ferré* 1984 ×2 | Prefer the page with ≥3× the votes of the runner-up. That settles **371 of the 878 ambiguous** entries |
| Gender twins | *Mexx Woman Cocktail Summer* vs *…Man* / *…Woman*; *Coffee Woman Duo* | Require the m/f token to agree whenever one side has it |
| Parfumo concatenates alternate names | *Bouquet de Victoria Bouquet de la Reine Victoria*, *Colonia Oud Colonia Intensa Oud* | Try each half when a name repeats a word block |
| Word order / initials | d'Orsay *P.S. Jusqu'à toi.* ↔ *Jusqu'à toi. P.S.* | Token-set comparison when every token matches |
| "Limited Edition" / "Summer" edition suffixes | *Forever Red Limited Edition* ↔ *Forever Red* | Add "limited" to the noise words. Seasonal editions are real separate perfumes, so leave those alone |
| Flanker not on Fragrantica | Clive Christian *for Men* vs *X For Men* (blocked by the one-to-one guard) | Correctly unmatched |
| Reformulation reissue under the same name | *Dior Homme* 2020 → the 2011 page | Flag year gaps over 2; prefer a year-tagged page when one exists |

## 4. Size of a notes + accords table (matched perfumes only)

The format mirrors `CatalogFile`: dictionaries plus parallel arrays. Each perfume has `[noteIdx, weight, …]` for top, middle, base and flat notes, and `[accordIdx, strength, …]`. The note names are Fragrantica's originals. Note families can be layered on top later, but never collapse the names into them.

| Slice | Perfumes | Notes / accords vocab | Raw | gzip |
|---|---|---|---|---|
| All matched | 27,312 | 1,765 / 86 | **3.05 MB** | **1.01 MB** |
| Top-1,000 matched | 905 | 686 / 69 | 0.12 MB | 0.04 MB |

Capping accords at 10 per perfume saves nothing, because Fragrantica already lists ≤10. Of the 27,312 matched perfumes, 25,239 (92%) have actual voted note weights, i.e. at least one weight above 0. The rest list notes without votes, all at 0, so for those it's presence data only. In the popular set, 893 of 905 have voted weights.

## 5. `reminds_me_of` coverage

"Good" means ≥20 up votes and up ≥ 2× down.

| Slice | Has any entry | ≥3 good | ≥3 good that are also in our catalog |
|---|---|---|---|
| Top-1,000 (905 ids) | 891 (98%) | **387 (43%)** | 174 (19%) |
| Rest (26,407 ids) | 23,748 (90%) | 1,140 (4%) | 541 (2%) |

In the top 1,000, the count of good entries per perfume looks like this: 0 → 254, 1 → 138, 2 → 126, 3–9 → 302, 10+ → 85. Of the 2,997 good targets, 1,331 (44%) are matched catalog perfumes. A "smells like" feature that falls back to note and accord similarity when the carousel is thin will reach far more perfumes than the carousel alone.

## 6. Recommendation

**Matching.** Make the stages above part of `npm run build-catalog`, deterministic and in this order: exact → normalised → fuzzy. Add the vote-count tie-break and the m/f-agreement rule. Ship exact and normalised links automatically. Ship fuzzy links only when the year agrees (±1), or when they're on a small reviewed allowlist. Keep a hand-edited `fragrantica-overrides.json` (catalog key → id, or `null` to block a link) for the popular misses and wrong-edition cases. That should land around 90% of popular perfumes with about 99% precision.

**Storage: static, no DB change.** Room fragrances store only `name`, `house`, `concentration` and `release_year`; there's no catalog id. So the link has to resolve through the same key the app already uses: `looseKey(name, house)` plus concentration and year → catalog entry → `fid`.
- Add `fid: number[]` (0 = none) to `CatalogFile`. That's about 200 KB raw before gzip (an estimate: 29k six-digit ids plus zeros).
- Ship `public/catalog/notes-<hash>.json` (~1 MB gzipped), loaded only by the features that need it.
- A `fragrance.fragrantica_id` column only becomes worth it later, if people should be able to fix a link from the UI, or if bottles typed in by hand (not from the catalog) need links. Even then it's optional and nullable, and the static map stays the default.
- Attribution ("Notes data: Fragrantica via Kaggle, CC BY-NC-SA 4.0") goes in the footer and in the notes file.

**Features it enables (rough effort, given the link and notes files exist):**

1. **Taste profile** ("you consistently rank oud-heavy perfumes high"): per member, take the tier score (S=4…D=0, centred on that member's mean) × note weight, summed per note or accord. Show the top 5 positive and top 3 negative notes, and the same for the group. Pure client-side math over data we already load. **~1–2 days** including UI.
2. **Recommendations**: score unranked catalog perfumes by cosine similarity between their accord + note-weight vector and the group's (or a member's) profile vector. Exclude perfumes already in the room. Show "why" chips (the top shared notes). 27k × ~25-dim sparse vectors is instant in the browser. **~2 days.**
3. **"Smells like"** on a fragrance's details: use the `reminds_me_of` entries that are in our catalog (vote-filtered, ~44% of good targets). Fall back to the nearest neighbours by note/accord vector. That means one more small static file of top-k neighbour ids (estimated ~0.3 MB gzipped for k=5, not measured). **~1–2 days.**
4. **Shared blind spots**: accords or notes that are prominent across the catalog's popular perfumes but missing or weak in everything the room has ranked ("nobody here has ranked anything leather- or aquatic-dominant"), each with 2–3 suggested perfumes from feature 2. **~1 day** once 1 and 2 exist.

Building the link itself (porting the matcher into `scripts/lib/`, the overrides file, the notes encoder, tests) is **~1.5–2 days**.

## Surprises

- **The catalog has lost leading numbers from perfume names.** Only 7 of 42,338 names start with a digit. Examples: "Million" (Paco Rabanne 1 Million), ", Faubourg" (Hermès 24, Faubourg), ":00 PM Friday Night" (Zara 9:00 PM), "° for Men", "$ Vip". `scripts/lib/parfumo.ts` doesn't strip digits, so it looks like the upstream TidyTuesday "clean" CSV did. It's user-visible today in search and in room bottles. The Parfumo URL slug in the source CSV still has the full name and could be used to repair names at build time. It would also give the catalog a stable source id. Worth a separate ticket.
- Catalog years disagree with Fragrantica by more than 2 years on 9% of links. Some catalog years look plainly wrong (4711 *Remix Cologne Edition 2023* is dated 1989).
- Parfumo's `pop` ranks some odd entries very high (ann fragrance, Al Battash, Craftoud). If "popular" ever matters in the UI, Fragrantica's `popularity.magnitude` is a better signal for linked perfumes.
