#!/usr/bin/env node
// Builds decks/precons.json, the bundled list of official preconstructed decks, from MTGJSON (https://mtgjson.com).
//
// usage: node scripts/precons.mjs [dir]
//   dir: an unpacked MTGJSON AllDeckFiles archive. Without it, DeckList.json and every included deck file are
//   downloaded (cached in $TMPDIR/aetherhub-precons, so a re-run only fetches new decks).
//
// Output: {"source": ..., "decks": [...]}, one deck per line. Each deck is
//   {id, file, name, code, type, date, format, cards: [[section, qty, name, set, number], ...]}
// `id` is negative and derived from the MTGJSON file name, so a deck keeps its id when the file is regenerated
// (lobbies and saved games refer to decks by id).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = 'https://mtgjson.com/api/v5';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'decks', 'precons.json');

/** Complete decks meant to be played as they come. Card bundles, half decks, land packs and promos are left out. */
const TYPES = new Set([
  'Commander Deck',
  'MTGO Commander Deck',
  'Historic Brawl Precon Deck',
  'Brawl Deck',
  'Theme Deck',
  'MTGO Theme Deck',
  'Intro Pack',
  'Planeswalker Deck',
  'Duel Deck',
  'MTGO Duel Deck',
  'Duel Of The Planeswalkers Deck',
  'Challenger Deck',
  'Pioneer Challenger Deck',
  'Event Deck',
  'Modern Event Deck',
  'Game Night Deck',
  'Clash Pack',
  'Guild Kit',
  'Premium Deck',
  'Enhanced Deck',
  'Advanced Deck',
  'Starter Deck',
  'Starter Kit',
  'Spellslinger Starter Kit',
  'Welcome Deck',
  'Sample Deck',
  'Halfdeck',
  'Arena Starter Deck',
  'Arena Starter Kit',
  'Arena Promotional Deck',
  'World Championship Deck',
  'Pro Tour Deck',
  'Planechase Deck',
  'Archenemy Deck',
  'Challenge Deck',
  'Dandan Deck',
]);

const SECTIONS = [
  ['commander', 'commander'],
  ['main', 'mainBoard'],
  ['side', 'sideBoard'],
  ['planar', 'planes'],
  ['schemes', 'schemes'],
];

function formatOf(type, commanders, mainCount) {
  if (type === 'Brawl Deck') return 'standardbrawl';
  if (type === 'Historic Brawl Precon Deck') return 'brawl';
  if (commanders && mainCount + commanders >= 95) return 'commander';
  return 'freeform';
}

/** FNV-1a: a stable id in -1..-2^30 for a deck file name. */
function idOf(file) {
  let h = 0x811c9dc5;
  for (const ch of file) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return -((h & 0x3fffffff) + 1);
}

async function fetchJson(url, cacheFile) {
  if (cacheFile && fs.existsSync(cacheFile) && fs.statSync(cacheFile).size) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  const res = await fetch(url, { headers: { 'User-Agent': 'aetherhub-precon-import' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  if (cacheFile) fs.writeFileSync(cacheFile, text);
  await new Promise((r) => setTimeout(r, 100));
  return JSON.parse(text);
}

async function loadDecks(dir) {
  if (dir) {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ file: f.slice(0, -5), data: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).data }))
      .filter((d) => TYPES.has(d.data.type));
  }
  const cache = path.join(os.tmpdir(), 'aetherhub-precons');
  fs.mkdirSync(cache, { recursive: true });
  const list = (await fetchJson(`${BASE}/DeckList.json`)).data.filter((d) => TYPES.has(d.type));
  const out = [];
  for (const [i, d] of list.entries()) {
    out.push({ file: d.fileName, data: (await fetchJson(`${BASE}/decks/${d.fileName}.json`, path.join(cache, d.fileName + '.json'))).data });
    if ((i + 1) % 100 === 0) console.log(`${i + 1} / ${list.length}`);
  }
  return out;
}

const src = process.argv[2];
const meta = await fetchJson(`${BASE}/Meta.json`).then((m) => m.data, () => null);
const decks = [];
const ids = new Map();
for (const { file, data: d } of await loadDecks(src)) {
  const cards = [];
  for (const [section, key] of SECTIONS) for (const c of d[key] || []) cards.push([section, c.count || 1, c.name, c.setCode, c.number]);
  const count = (s) => cards.filter((c) => c[0] === s).reduce((n, c) => n + c[1], 0);
  if (!count('main') && !count('commander')) continue;
  const id = idOf(file);
  if (ids.has(id)) throw new Error(`id clash: ${file} and ${ids.get(id)}`);
  ids.set(id, file);
  decks.push({ id, file, name: d.name, code: d.code, type: d.type, date: d.releaseDate ?? null, format: formatOf(d.type, count('commander'), count('main')), cards });
}
// Planechase Anthology's planes and phenomena came as one pile in the box, not with its four decks: they are listed as a
// planar deck of their own.
const PLANE_SETS = [{ set: 'OPCA', file: 'PlanechaseAnthologyPlanes_OPCA', name: 'Planechase Anthology Planes', type: 'Planechase Deck' }];
for (const x of PLANE_SETS) {
  const set = (await fetchJson(`${BASE}/${x.set}.json`)).data;
  const cards = set.cards
    .filter((c) => c.types.includes('Plane') || c.types.includes('Phenomenon'))
    .sort((a, b) => parseInt(a.number, 10) - parseInt(b.number, 10))
    .map((c) => ['planar', 1, c.name, x.set, c.number]);
  if (!cards.length) throw new Error(`${x.set}: no planes found`);
  const id = idOf(x.file);
  if (ids.has(id)) throw new Error(`id clash: ${x.file} and ${ids.get(id)}`);
  ids.set(id, x.file);
  decks.push({ id, file: x.file, name: x.name, code: x.set, type: x.type, date: set.releaseDate ?? null, format: 'planar', cards });
}
// One of every scheme: the schemes of the Archenemy and Commander decks (each from the earliest deck that has it) plus
// the promo schemes that never came in a deck.
const PROMO_SCHEMES = [
  ["Perhaps You've Met My Cohort", 'DCI', '55'],
  ['Your Inescapable Doom', 'DCI', '56'],
  ['Drench the Soil in Their Blood', 'DCI', '57'],
  ['Imprison This Insolent Wretch', 'DCI', '58'],
];
{
  const seen = new Map();
  let date = null;
  for (const d of [...decks].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) {
    for (const c of d.cards) {
      if (c[0] !== 'schemes' || seen.has(c[2])) continue;
      seen.set(c[2], ['schemes', 1, c[2], c[3], c[4]]);
      if (d.date && (!date || d.date > date)) date = d.date;
    }
  }
  for (const [name, set, number] of PROMO_SCHEMES) if (!seen.has(name)) seen.set(name, ['schemes', 1, name, set, number]);
  const file = 'AllSchemes';
  const id = idOf(file);
  if (ids.has(id)) throw new Error(`id clash: ${file} and ${ids.get(id)}`);
  ids.set(id, file);
  const cards = [...seen.values()].sort((a, b) => a[2].localeCompare(b[2]));
  decks.push({ id, file, name: 'All Schemes', code: 'Archenemy', type: 'Archenemy Deck', date, format: 'schemes', cards });
}
decks.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.name.localeCompare(b.name));
const source = `MTGJSON ${meta?.version ?? '(version unknown)'}`;
fs.writeFileSync(OUT, `{"source":${JSON.stringify(source)},"decks":[\n${decks.map((d) => JSON.stringify(d)).join(',\n')}\n]}\n`);
console.log(`${decks.length} decks written to ${path.relative(process.cwd(), OUT)} (${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB)`);
