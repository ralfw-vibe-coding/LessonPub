// Regeln ohne Ein-/Ausgabe: Namen, Adressen, Dateipfade, Materialien.
export class Fehler extends Error {
  constructor(status, text) { super(text); this.status = status; }
}

export const TEIL = 4_000_000;            // Netlify nimmt ca. 4,5 MB binaer pro Anfrage an
export const MAX_DATEI = 19_000_000;      // gestreamte Antworten sind auf 20 MB begrenzt
export const MAX_DATEIEN = 500;

export const slug = s => String(s).toLowerCase().normalize('NFC')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const RESERVIERT = new Set(['api', 'vendor']);

function text(wert, feld, max) {
  const t = String(wert ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!t) throw new Fehler(400, `Das Feld „${feld}“ fehlt.`);
  if (t.length > max) throw new Fehler(400, `Das Feld „${feld}“ ist länger als ${max} Zeichen.`);
  return t;
}
export const pruefeThema = t => text(t, 'thema', 150);
export const pruefeNotiz = t => String(t ?? '').trim().slice(0, 300);

export function pruefeDatum(d) {
  const t = text(d, 'datum', 10);
  const x = new Date(t + 'T12:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || isNaN(x) || x.toISOString().slice(0, 10) !== t)
    throw new Fehler(400, 'Das Datum muss gültig sein und die Form JJJJ-MM-TT haben, zum Beispiel 2027-01-04.');
  return t;
}

export function pruefeStunde({ klasse, fach, datum }) {
  const k = text(klasse, 'klasse', 30), f = text(fach, 'fach', 40), d = pruefeDatum(datum);
  if (!slug(k) || RESERVIERT.has(slug(k))) throw new Fehler(400, `„${k}“ geht nicht als Klasse.`);
  if (!slug(f)) throw new Fehler(400, `„${f}“ geht nicht als Fach.`);
  return { klasse: k, fach: f, datum: d, id: `${slug(k)}/${slug(f)}/${d}` };
}

export function pruefePfad(p) {
  const t = String(p ?? '').normalize('NFC').replace(/^\.\//, '');
  const teile = t.split('/');
  if (!t || t.length > 180 || /[\\\u0000-\u001f]/.test(t) || teile.some(x => !x || x.startsWith('.')))
    throw new Fehler(400, `Der Dateipfad „${t.slice(0, 80)}“ ist nicht erlaubt.`);
  if (/^v\d+$/.test(teile[0]))
    throw new Fehler(400, `Der Name „${teile[0]}“ ist für Versionen reserviert. Bitte umbenennen.`);
  return t;
}

export const adresse = (u, version) => `/${u.klasseSlug}/${u.fachSlug}/${u.datum}-${u.code}/${version ? `v${version}/` : ''}`;

const lesbar = s => { s = s.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || s; return s[0].toUpperCase() + s.slice(1); };
export const pfadUrl = p => p.split('/').map(encodeURIComponent).join('/');

// Was jemand oeffnen kann: Webseiten, Ordner mit index.html (= App) und PDFs.
// Sind HTML-Seiten mit <meta name="lessonpub" content="kachel"> gekennzeichnet, zaehlen bei HTML nur diese.
export function materialien(dateien) {
  const apps = dateien.filter(d => /\/index\.html?$/i.test(d.pfad)).map(d => ({ d, ordner: d.pfad.replace(/index\.html?$/i, '') }))
    .filter((a, _, alle) => !alle.some(b => b !== a && a.ordner.startsWith(b.ordner)));
  const app = (d, ordner) => ({ art: 'App', titel: d.titel || lesbar(ordner.split('/').at(-2)), pfad: ordner });
  const seite = d => ({ art: 'Webseite', titel: d.titel || lesbar(d.pfad.split('/').pop()), pfad: d.pfad });
  const markiert = dateien.filter(d => d.kachel);
  const aus = markiert.length
    ? markiert.map(d => /\/index\.html?$/i.test(d.pfad) ? app(d, d.pfad.replace(/index\.html?$/i, '')) : seite(d))
    : apps.map(({ d, ordner }) => app(d, ordner));
  for (const d of dateien) {
    if (apps.some(a => d.pfad.startsWith(a.ordner))) continue;
    if (/\.html?$/i.test(d.pfad)) { if (!markiert.length) aus.push(seite(d)); }
    else if (/\.pdf$/i.test(d.pfad)) aus.push({ art: 'PDF', titel: lesbar(d.pfad.split('/').pop()), pfad: d.pfad, groesse: d.groesse });
  }
  const rang = { Webseite: 0, App: 1, PDF: 2 };
  return aus.sort((a, b) => rang[a.art] - rang[b.art] || a.titel.localeCompare(b.titel, 'de')).map(m => ({ ...m, url: pfadUrl(m.pfad) }));
}

export const htmlKachel = html => (html.replace(/<!--[\s\S]*?-->/g, '').match(/<meta\b[^>]*>/gi) ?? [])
  .some(m => /\bname\s*=\s*["']?lessonpub["'\s/>]/i.test(m) && /\bcontent\s*=\s*["']?\s*kachel\s*["'\s/>]/i.test(m));

export function htmlTitel(html) {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  if (!t) return '';
  const e = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', ndash: '–', mdash: '—' };
  return t.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|(\w+));/gi, (m, d, h, n) => n ? e[n] ?? m : String.fromCodePoint(d ? +d : parseInt(h, 16)))
    .replace(/\s+/g, ' ').trim().slice(0, 120);
}

const TYPEN = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', xml: 'application/xml', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', wasm: 'application/wasm', zip: 'application/zip' };
export function typ(pfad) {
  const t = TYPEN[pfad.split('.').pop().toLowerCase()] ?? 'application/octet-stream';
  return /^text|json|xml/.test(t) ? t + '; charset=utf-8' : t;
}
