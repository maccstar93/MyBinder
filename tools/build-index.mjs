// MyBinder – Bild-Index für den Kamera-Scanner
// Lädt alle Kartenbilder von TCGdex, berechnet pro Karte die Bild-Merkmale (tools/feat.js)
// und schreibt scan/en.json + scan/en.bin (für deutsche und englische Karten) sowie scan/ja.*.
// Läuft als GitHub-Ablauf (.github/workflows/scan-index.yml); bereits berechnete Karten werden wiederverwendet.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'scan');
const API = 'https://api.tcgdex.net/v2';
const ASSETS = 'https://assets.tcgdex.net/';
const MOCK = process.env.MOCK || '';            // nur für lokale Tests: Ordner mit Testdaten
const LIMIT = +process.env.LIMIT || 0;          // nur für Tests: höchstens so viele neue Bilder
const CONC = +process.env.CONC || 16;
const {FEAT, cardFeat} = new Function(fs.readFileSync(path.join(HERE, 'feat.js'), 'utf8') + ';return {FEAT,cardFeat}')();
const REC = 16 + FEAT.CB;                       // Bytes pro Karte: 128-Bit-Hash + Farbraster

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJson(url) {
  if (MOCK) { const f = path.join(MOCK, url.replace(API + '/', '').replace(/\//g, '_') + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (r.status === 404) return null; if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); }
    catch (e) { if (i >= 4) throw e; await sleep(1500 * (i + 1)); }
  }
}
async function getImage(base) {
  if (MOCK) { const f = path.join(MOCK, 'img', base.replace(ASSETS, '') + '.png'); return fs.existsSync(f) ? fs.readFileSync(f) : null; }
  for (const ext of ['/low.webp', '/low.png', '/high.webp']) {
    for (let i = 0; i < 3; i++) {
      try { const r = await fetch(base + ext); if (r.status === 404) break; if (!r.ok) throw Error('HTTP ' + r.status); return Buffer.from(await r.arrayBuffer()); }
      catch { await sleep(1000 * (i + 1)); }
    }
  }
  return null;
}
async function featOf(buf) {
  const {data} = await sharp(buf).flatten({background: '#ffffff'}).resize(FEAT.W, FEAT.H, {fit: 'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject: true});
  return cardFeat(data);
}
const isPocket = x => /\/tcgp\//.test(x.image || '') || /^(A\d|B\d|P-A|P-B)/.test(x.id);
const imgKey = (lang, u) => u.replace(ASSETS + lang + '/', '');

function loadOld(name) {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(OUT, name + '.json'), 'utf8'));
    const bin = fs.readFileSync(path.join(OUT, name + '.bin'));
    const n = meta.cards.length, m = new Map();
    meta.cards.forEach((c, i) => m.set(c[0], {img: c[3], h: bin.subarray(i * 16, i * 16 + 16), c: bin.subarray(n * 16 + i * FEAT.CB, n * 16 + (i + 1) * FEAT.CB)}));
    return m;
  } catch { return new Map(); }
}

async function build(lang, name) {
  const list = (await getJson(`${API}/${lang}/cards`) || []).filter(x => x && x.id && x.image && !isPocket(x));
  console.log(`${name}: ${list.length} Karten mit Bild auf ${lang}`);
  const old = loadOld(name), rows = [], todo = [];
  for (const x of list) {
    const key = imgKey(lang, x.image), o = old.get(x.id), row = {id: x.id, localId: String(x.localId ?? ''), name: x.name || '', img: key, h: null, c: null};
    if (o && o.img === key) { row.h = Buffer.from(o.h); row.c = Buffer.from(o.c); } else todo.push({row, o});
    rows.push(row);
  }
  const jobs = LIMIT ? todo.slice(0, LIMIT) : todo;
  console.log(`${name}: ${rows.length - todo.length} wiederverwendet, ${jobs.length} neu zu berechnen`);
  let done = 0, failed = 0, next = 0;
  await Promise.all(Array.from({length: CONC}, async () => {
    while (next < jobs.length) {
      const {row, o} = jobs[next++];
      try {
        const buf = await getImage(ASSETS + lang + '/' + row.img);
        if (!buf) throw Error('kein Bild');
        const f = await featOf(buf);
        row.h = Buffer.from(f.h.buffer); row.c = Buffer.from(f.c);
      } catch { failed++; if (o) { row.h = Buffer.from(o.h); row.c = Buffer.from(o.c); } }
      if (++done % 500 === 0) console.log(`${name}: ${done}/${jobs.length}`);
    }
  }));
  const ok = rows.filter(r => r.h).sort((a, b) => a.id.localeCompare(b.id, 'en', {numeric: true}));
  const n = ok.length, bin = Buffer.alloc(n * REC);
  ok.forEach((r, i) => { r.h.copy(bin, i * 16); r.c.copy(bin, n * 16 + i * FEAT.CB); });
  const meta = {v: 1, lang, built: new Date().toISOString(), n, cards: ok.map(r => [r.id, r.localId, r.name, r.img])};
  if (lang === 'en') {
    const de = (await getJson(`${API}/de/cards`) || []).filter(x => x && x.id && !isPocket(x));
    const enImg = new Map(ok.map(r => [r.id, r.img]));
    // [deutscher Name, Bild: 1 = gleicher Pfad wie englisch, 0 = keins, sonst eigener Pfad]
    meta.de = Object.fromEntries(de.filter(x => enImg.has(x.id)).map(x => { const k = x.image ? imgKey('de', x.image) : ''; return [x.id, [x.name || '', !k ? 0 : k === enImg.get(x.id) ? 1 : k]]; }));
  }
  fs.mkdirSync(OUT, {recursive: true});
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(meta));
  fs.writeFileSync(path.join(OUT, name + '.bin'), bin);
  console.log(`${name}: fertig – ${n} Karten im Index, ${failed} Bilder nicht ladbar`);
  return n;
}

const counts = {en: await build('en', 'en'), ja: await build('ja', 'ja')};
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({built: new Date().toISOString(), counts}));
