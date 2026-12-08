// Fragrantica note names -> the catalog's (Parfumo's) spelling, for what a bottle STORES. The
// room's "By note" overlap compares the note strings saved on bottles, so a bottle added from
// Fragrantica should say "oud", not "agarwood (oud)", when the rest of the room's bottles (from the
// Parfumo catalog) say "oud". Same idea as accord-map.ts, but much more conservative: only the same
// material under another spelling or a plain synonym. A note with no confident Parfumo equivalent
// keeps its Fragrantica name. "Rose petals", "vanilla bean" or "Madagascar vanilla" are NOT folded
// into their base note here (the search families do that; a stored bottle keeps the detail).
// The search table keeps Fragrantica's original names. Reviewed table: docs/note-mapping.md.
// Keys and values are lowercased, as stored (normalizeNote). Every value is a note the Parfumo
// catalog uses and no key is one (note-map.test.ts checks this against the built catalog).
import { normalizeNote } from './overlap';

const SPELLING: Record<string, string> = {
  // punctuation, spacing, accents
  'lily-of-the-valley': 'lily of the valley',
  'black currant': 'blackcurrant',
  'black currant leaf': 'blackcurrant leaf',
  'black currant blossom': 'blackcurrant blossom',
  'red currant leaf': 'redcurrant leaf',
  praline: 'praliné',
  passionfruit: 'passion fruit',
  'oak moss': 'oakmoss',
  'ylang ylang': 'ylang-ylang',
  mate: 'maté',
  tiare: 'tiaré',
  'tiare flower': 'tiaré',
  'sea water': 'seawater',
  'teak wood': 'teakwood',
  'iso e super': 'iso-e-super',
  lemongrass: 'lemon grass',
  'night blooming jasmine': 'night-blooming jasmine',
  'night blooming cereus': 'night-blooming cereus',
  wildflowers: 'wild flowers',
  'acácia': 'acacia',
  'creme brulee': 'crème brûlée',
  'marron glace': 'marron glacé',
  'white ginger lily': 'white gingerlily',
  gunpowder: 'gun powder',
  'amyl salicylate': 'amylsalicylate',
  'mock orange': 'mock-orange',
  'angels trumpet': "angel's trumpet",
  'sweet grass': 'sweetgrass',
  peppertree: 'pepper tree',
  'forget me not': 'forget-me-not',
  'star fruit': 'starfruit',
  jellybean: 'jelly bean',
  curacao: 'curaçao',
  'lip gloss': 'lipgloss',
  'baby’s breath': "baby's breath",
  'blonde woods': 'blond woods',
  'tyger lily': 'tiger lily',
  whiskey: 'whisky',
  licorice: 'liquorice',
  'cacao butter': 'cocoa butter',
  // place names spelled Parfumo's way
  'virginian cedar': 'virginia cedar',
  'guatemalan cardamom': 'guatemala cardamom',
  'siam benzoin': 'benzoin siam',
  'thailand oud': 'thai oud',
  'madagascar ylang-ylang': 'madagascan ylang-ylang',
  'madagascar vetiver': 'madagascan vetiver',
  'madagascar sandalwood': 'madagascan sandalwood',
  // Parfumo calls every mandarin "mandarin orange"
  mandarin: 'mandarin orange',
  'italian mandarin': 'italian mandarin orange',
  'sicilian mandarin': 'sicilian mandarin orange',
  'green mandarin': 'green mandarin orange',
  'mandarin leaf': 'mandarin orange leaf',
  'mandarin blossom': 'mandarin orange blossom',
  // singular / plural
  cloves: 'clove',
  'juniper berries': 'juniper berry',
  dates: 'date',
  grapes: 'grape',
  'solar notes': 'solar note',
  'carrot seeds': 'carrot seed',
  'celery seeds': 'celery seed',
  'pine needles': 'pine needle',
  'pine tree needles': 'pine needle',
  laurels: 'laurel',
  'currant buds': 'currant bud',
  lactones: 'lactone',
  ionones: 'ionone',
  'cedar needles': 'cedar needle',
  snowdrops: 'snowdrop',
  'goji berries': 'goji berry',
  'cedar roots': 'cedar root',
  'poplar buds': 'poplar bud',
  macarons: 'macaron',
  mushroom: 'mushrooms',
  resin: 'resins',
  'dry wood': 'dry woods',
  'white wood': 'white woods',
  'white blossom': 'white blossoms',
  'fresh note': 'fresh notes',
  'tropical fruit': 'tropical fruits',
  seashells: 'sea shell',
  ember: 'embers',
  'violet leaves': 'violet leaf',
  'cedar leaves': 'cedar leaf',
  // typos in the source
  vanila: 'vanilla',
  myrhh: 'myrrh',
  vetyver: 'vetiver',
  sandalowood: 'sandalwood',
  hiacynth: 'hyacinth',
  rhuburb: 'rhubarb',
  cardamon: 'cardamom',
  cinammon: 'cinnamon',
  marshamallow: 'marshmallow',
  camelia: 'camellia',
  'gurjan balsam': 'gurjum balsam',
  // trademarked materials: same product, other mark
  akigalawood: 'akigalawood®',
  mahonial: 'mahonial®',
  georgywood: 'georgywood®',
  ambrocenide: 'ambrocenide®',
  ambertonic: 'ambertonic®',
  rosyfolia: 'rosyfolia®',
  petalia: 'petalia®',
  helvetolide: 'helvetolide®',
  pomarose: 'pomarose®',
  sinfonide: 'sinfonide®',
  mystikal: 'mystikal®',
  cascalone: 'cascalone®',
  muscenone: 'muscenone®',
  paradisone: 'paradisone®',
  cetalox: 'cetalox®',
  calypsone: 'calypsone®',
  moxalone: 'moxalone®',
  diviniris: 'diviniris®',
  clearwood: 'clearwood™',
  dreamwood: 'dreamwood™',
  'ambrofix™': 'ambrofix',
  'orcanox™': 'orcanox',
  'ambrostar™': 'ambrostar',
  'velvione™': 'velvione®',
  'cosmofruit™': 'cosmofruit®',
  'ambermax™': 'ambermax®',
  'nympheal™': 'nympheal®',
  'ambrox® super': 'ambrox super',
};

const SYNONYM: Record<string, string> = {
  'agarwood (oud)': 'oud',
  agarwood: 'oud',
  olibanum: 'frankincense',
  vanille: 'vanilla', // French
  orris: 'orris root',
  'iris butter': 'orris butter',
  'iris flower': 'iris',
  cassis: 'blackcurrant', // French
  tonka: 'tonka bean',
  litchi: 'lychee',
  cacao: 'cocoa',
  'guaiac wood': 'gaiac wood',
  elemi: 'elemi resin',
  'ambrette (musk mallow)': 'ambrette',
  'cypriol oil or nagarmotha': 'cypriol',
  'cypriol oil': 'cypriol',
  anise: 'aniseed', // not star anise, a different plant
  'tolu balsam': 'tolu balm',
  'copaiba balm': 'copaiba balsam',
  'copahu balm': 'copaiba balsam',
  'palisander rosewood': 'rosewood',
  'woodsy notes': 'woody notes',
  'animal notes': 'animalic notes',
  'sea notes': 'marine notes',
  'water notes': 'aquatic notes',
  'watery notes': 'aquatic notes',
  citruses: 'citrus fruits',
  'white flowers': 'white blossoms',
  'lime (linden) blossom': 'linden blossom',
  champaca: 'champaca flower',
  'mastic or lentisque': 'mastic',
  'matcha tea': 'matcha',
  'carambola (star fruit)': 'starfruit',
  'java vetiver oil': 'java vetiver',
  mirabelle: 'mirabelle plum',
  'buchu or agathosma': 'buchu',
  'nard himalayan (jatamansi)': 'spikenard',
  'baie rose': 'pink pepper', // French
  'rose de mai': 'may rose', // French
  civetta: 'civet',
  sandal: 'sandalwood',
  'ebony wood': 'ebony',
  hortensia: 'hydrangea',
  bigarade: 'bitter orange',
  allspice: 'pimento',
  storax: 'styrax',
  liatris: 'liatris spicata',
  maninka: 'maninka fruit',
  copal: 'copal resin',
  'cactus flower': 'cactus blossom',
  'pine tree': 'pine',
  'chili pepper': 'chili',
  'rock rose': 'cistus',
  pitahaya: 'dragon fruit',
  'monoi oil': 'monoï',
  'tobacco blossom': 'tobacco flower',
  gentiana: 'gentian',
  'lemon balm': 'melissa',
  'vanilla flower': 'vanilla blossom',
};

export type NoteMapKind = 'spelling' | 'synonym';

/** Every mapping with its kind, for the review document. */
export const NOTE_MAP_ENTRIES: Array<[from: string, to: string, kind: NoteMapKind]> = [
  ...Object.entries(SPELLING).map(([f, t]) => [f, t, 'spelling'] as [string, string, NoteMapKind]),
  ...Object.entries(SYNONYM).map(([f, t]) => [f, t, 'synonym'] as [string, string, NoteMapKind]),
];

export const NOTE_MAP: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, SPELLING, SYNONYM);

/** A Fragrantica note name as a bottle stores it: lowercased, in Parfumo's spelling when there is a clear one. */
export function toParfumoNote(note: string): string {
  const n = normalizeNote(note);
  return NOTE_MAP[n] ?? n;
}

/** One pyramid level's notes as stored: mapped, duplicates merged ("agarwood" + "oud" -> "oud"), order kept. */
export function toParfumoNotes(notes: string[]): string[] {
  return [...new Set(notes.map(toParfumoNote).filter(Boolean))];
}
