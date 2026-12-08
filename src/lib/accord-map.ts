// Fragrantica accords -> the catalog's (Parfumo's) 21 accords, for what a bottle STORES. The
// room's Overlap and taste maths read bottle accords, so a bottle added from Fragrantica must use
// the same vocabulary as every other bottle. The original Fragrantica accords, with strengths,
// stay in the perfume table for search, taste weighting and similarity.
// Reviewed table: docs/accord-mapping.md lists it with counts. null = no sensible Parfumo accord,
// dropped. Keys are Fragrantica's accord names, lowercased.

export const PARFUMO_ACCORDS = [
  'floral', 'spicy', 'sweet', 'woody', 'fresh', 'fruity', 'citrus', 'green', 'powdery', 'synthetic', 'oriental',
  'creamy', 'gourmand', 'resinous', 'smoky', 'aquatic', 'leathery', 'earthy', 'animal', 'chypre', 'fougère',
] as const;
export type ParfumoAccord = (typeof PARFUMO_ACCORDS)[number];

/** Parfumo lists at most five main accords per perfume. */
export const MAX_BOTTLE_ACCORDS = 5;

export const ACCORD_MAP: Record<string, ParfumoAccord | null> = {
  // same idea, same word
  woody: 'woody', sweet: 'sweet', powdery: 'powdery', citrus: 'citrus', fruity: 'fruity', floral: 'floral',
  fresh: 'fresh', green: 'green', earthy: 'earthy', aquatic: 'aquatic', smoky: 'smoky', gourmand: 'gourmand',
  // spices
  'fresh spicy': 'spicy', 'warm spicy': 'spicy', 'soft spicy': 'spicy', cinnamon: 'spicy', anis: 'spicy', spice: 'spicy',
  // flowers
  'white floral': 'floral', 'yellow floral': 'floral', rose: 'floral', iris: 'floral', violet: 'floral', tuberose: 'floral',
  // fruit
  tropical: 'fruity', cherry: 'fruity', pear: 'fruity',
  // herbs and greens
  aromatic: 'green', herbal: 'green', conifer: 'green', cannabis: 'green', terpenic: 'green', lavender: 'fougère',
  // ambers, resins, woods
  amber: 'oriental', balsamic: 'resinous', oud: 'woody', foresty: 'woody',
  // earth and moss
  patchouli: 'earthy', mossy: 'chypre', clay: 'earthy', 'wet plaster': 'earthy', sand: 'earthy',
  // animal and leather
  animalic: 'animal', leather: 'leathery', tobacco: 'smoky',
  // water and air
  marine: 'aquatic', ozonic: 'aquatic', salty: 'aquatic', soapy: 'fresh',
  // creamy and edible
  lactonic: 'creamy', milky: 'creamy', coconut: 'creamy', vanilla: 'gourmand', caramel: 'gourmand',
  nutty: 'gourmand', almond: 'gourmand', cacao: 'gourmand', chocolate: 'gourmand', coffee: 'gourmand',
  honey: 'sweet', beeswax: 'sweet',
  // aldehydes and industrial
  aldehydic: 'synthetic', metallic: 'synthetic', vinyl: 'synthetic', plastic: 'synthetic', rubber: 'synthetic',
  gasoline: 'synthetic', asphault: 'synthetic', 'industrial glue': 'synthetic', varnish: 'synthetic',
  'tennis ball': 'synthetic', 'brown scotch tape': 'synthetic', 'hot iron': 'synthetic', oily: 'synthetic',
  // no Parfumo accord means this
  musky: null, rum: null, whiskey: null, wine: null, champagne: null, vodka: null, sake: null, alcohol: null,
  'coca-cola': null, sour: null, bitter: null, savory: null, camphor: null, mineral: null, paper: null,
  meat: null, bbq: null, bacon: null,
};

/**
 * Fragrantica accords, strongest first -> at most five Parfumo accords, in that order, without
 * duplicates. Unknown and unmapped accords are dropped.
 */
export function toParfumoAccords(fragranticaAccords: string[]): ParfumoAccord[] {
  const out: ParfumoAccord[] = [];
  for (const a of fragranticaAccords) {
    const mapped = ACCORD_MAP[a.trim().toLowerCase()];
    if (mapped && !out.includes(mapped)) out.push(mapped);
    if (out.length >= MAX_BOTTLE_ACCORDS) break;
  }
  return out;
}
