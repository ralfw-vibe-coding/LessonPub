// Ablage in Netlify Blobs.
//   daten:   unterricht/<klasse>/<fach>/<datum>  ein JSON je Unterricht, mit allen Versionen
//            upload/<id>                         begonnene, noch nicht veroeffentlichte Version
//            einstellungen, versuche/...
//   dateien: <klasse>/<fach>/<datum>/<upload>/<teil>/<pfad>
import { randomBytes, randomInt } from 'node:crypto';
import { Fehler, MAX_DATEI, MAX_DATEIEN, TEIL, adresse, htmlKachel, htmlTitel } from './modell.mjs';

const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';   // ohne leicht verwechselbare Zeichen
const kuerzel = n => Array.from({ length: n }, () => ABC[randomInt(ABC.length)]).join('');
const TAG = 86_400_000;

async function parallel(liste, fn, breite = 20) {
  const aus = new Array(liste.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(breite, liste.length) }, async () => {
    while (i < liste.length) { const n = i++; aus[n] = await fn(liste[n]); }
  }));
  return aus;
}

const bekannt = new Map();   // key -> { etag, wert }; spart beim Auflisten das erneute Lesen

export function speicher(daten, dateien) {
  const key = id => `unterricht/${id}`;

  async function lies(id) { return daten.get(key(id), { type: 'json' }); }

  async function alle() {
    const { blobs } = await daten.list({ prefix: 'unterricht/' });
    const us = await parallel(blobs, async b => {
      const c = bekannt.get(b.key);
      if (c && c.etag === b.etag) return c.wert;
      const wert = await daten.get(b.key, { type: 'json' });
      if (wert) bekannt.set(b.key, { etag: b.etag, wert });
      return wert;
    }, 40);
    return us.filter(Boolean);
  }

  // Lesen, aendern, nur schreiben, wenn inzwischen niemand sonst geschrieben hat.
  async function aendere(id, fn) {
    for (let v = 0; v < 6; v++) {
      const r = await daten.getWithMetadata(key(id), { type: 'json' });
      if (!r) throw new Fehler(404, 'Diesen Unterricht gibt es nicht.');
      const neu = fn(structuredClone(r.data));
      const { modified } = await daten.setJSON(key(id), neu, { onlyIfMatch: r.etag });
      if (modified) return neu;
      await new Promise(w => setTimeout(w, 40 * (v + 1)));
    }
    throw new Fehler(409, 'Der Unterricht wird gerade an anderer Stelle geändert. Bitte noch einmal versuchen.');
  }

  // Legt den Unterricht an, falls es ihn nicht gibt. Damit steht die Adresse fest.
  async function reserviere(s, thema) {
    const da = await lies(s.id);
    if (da) return da;
    const andere = await alle();
    const [klasseSlug, fachSlug] = s.id.split('/');
    const u = {
      id: s.id, klasseSlug, fachSlug, datum: s.datum, code: kuerzel(4), thema,
      // gleiche Schreibweise wie bisher: „mathe“ landet bei „Mathe“
      klasse: andere.find(a => a.klasseSlug === klasseSlug)?.klasse ?? s.klasse,
      fach: andere.find(a => a.fachSlug === fachSlug)?.fach ?? s.fach,
      merkliste: true, archiviert: false, versionen: [],
    };
    const { modified } = await daten.setJSON(key(s.id), u, { onlyIfNew: true });
    return modified ? u : lies(s.id);
  }

  const loesche = async (store, prefix) => { const { blobs } = await store.list({ prefix }); await parallel(blobs, b => store.delete(b.key)); };

  async function verwirf(upload) {
    const up = await daten.get(`upload/${upload}`, { type: 'json' });
    if (!up) return;
    // Bereits veroeffentlichte Dateien nie loeschen
    const u = await lies(up.id);
    if (!u?.versionen.some(v => v.upload === upload)) await loesche(dateien, `${up.id}/${upload}/`);
    await daten.delete(`upload/${upload}`);
  }

  async function raeumeAuf() {
    const { blobs } = await daten.list({ prefix: 'upload/' });
    for (const b of blobs.slice(0, 20)) {
      const up = await daten.get(b.key, { type: 'json' });
      if (up && Date.now() - Date.parse(up.am) > TAG) await verwirf(b.key.slice(7));
    }
  }

  async function beginne(s, thema, notiz) {
    await raeumeAuf();
    const u = await reserviere(s, thema);
    const upload = randomBytes(12).toString('hex');
    await daten.setJSON(`upload/${upload}`, { id: u.id, thema, notiz, am: new Date().toISOString() });
    return { upload, u };
  }

  async function holeUpload(upload) {
    const up = /^[0-9a-f]{24}$/.test(upload) && await daten.get(`upload/${upload}`, { type: 'json' });
    if (!up) throw new Fehler(404, 'Diesen Upload gibt es nicht oder nicht mehr. Bitte neu beginnen.');
    return up;
  }

  async function ladeHoch(upload, pfad, teil, blob) {
    const up = await holeUpload(upload);
    if (blob.size > TEIL) throw new Fehler(413, `Ein Teil darf höchstens ${TEIL} Bytes haben.`);
    if (!Number.isInteger(teil) || teil < 0 || teil * TEIL + blob.size > MAX_DATEI)
      throw new Fehler(413, `„${pfad}“ ist zu groß. Erlaubt sind ${MAX_DATEI / 1e6} MB je Datei.`);
    const bytes = await blob.arrayBuffer();
    const kopf = teil === 0 && /\.html?$/i.test(pfad) ? new TextDecoder().decode(bytes.slice(0, 200_000)) : '';
    await dateien.set(`${up.id}/${upload}/${teil}/${pfad}`, bytes, { metadata: { groesse: blob.size, titel: htmlTitel(kopf), kachel: htmlKachel(kopf) } });
  }

  async function veroeffentliche(upload) {
    const up = await holeUpload(upload);
    const prefix = `${up.id}/${upload}/`;
    const { blobs } = await dateien.list({ prefix });
    const teile = await parallel(blobs, async b => {
      const rest = b.key.slice(prefix.length), i = rest.indexOf('/');
      const m = (await dateien.getMetadata(b.key))?.metadata ?? {};
      return { teil: +rest.slice(0, i), pfad: rest.slice(i + 1), groesse: +m.groesse || 0, titel: m.titel, kachel: m.kachel };
    });
    const map = new Map();
    for (const t of teile.sort((a, b) => a.teil - b.teil)) {
      const d = map.get(t.pfad) ?? { pfad: t.pfad, groesse: 0, teile: 0 };
      if (t.teil !== d.teile || d.groesse !== t.teil * TEIL) throw new Fehler(409, `„${t.pfad}“ ist unvollständig. Bitte die Datei noch einmal hochladen.`);
      d.teile++; d.groesse += t.groesse; if (t.titel) d.titel = t.titel; if (t.kachel) d.kachel = true;
      map.set(t.pfad, d);
    }
    if (!map.size) throw new Fehler(400, 'Es wurden noch keine Dateien hochgeladen.');
    if (map.size > MAX_DATEIEN) throw new Fehler(413, `Ein Paket darf höchstens ${MAX_DATEIEN} Dateien haben.`);
    const liste = [...map.values()].sort((a, b) => a.pfad.localeCompare(b.pfad, 'de'));
    const u = await aendere(up.id, u => {
      if (u.versionen.some(v => v.upload === upload)) return u;
      u.versionen.unshift({ nr: (u.versionen[0]?.nr ?? 0) + 1, upload, am: new Date().toISOString(), notiz: up.notiz, dateien: liste });
      u.thema = up.thema; u.archiviert = false;
      return u;
    });
    await daten.delete(`upload/${upload}`);
    return u;
  }

  async function entferne(id) {
    if (!await lies(id)) throw new Fehler(404, 'Diesen Unterricht gibt es nicht.');
    await daten.delete(key(id));
    await loesche(dateien, `${id}/`);
  }

  // Liest [von, bis] einer Datei als Strom, ueber Teilgrenzen hinweg.
  function strom(u, version, datei, von = 0, bis = datei.groesse - 1) {
    let t = Math.floor(von / TEIL);
    return new ReadableStream({
      async pull(c) {
        if (t * TEIL > bis || t >= datei.teile) return c.close();
        const b = await dateien.get(`${u.id}/${version.upload}/${t}/${datei.pfad}`, { type: 'arrayBuffer' });
        if (!b) return c.error(new Error('Dateiteil fehlt'));
        const a = Math.max(0, von - t * TEIL), e = Math.min(b.byteLength, bis - t * TEIL + 1);
        t++;
        if (e > a) c.enqueue(new Uint8Array(b, a, e - a)); else c.close();
      },
    });
  }

  return { lies, alle, aendere, reserviere, beginne, ladeHoch, veroeffentliche, verwirf, entferne, strom, daten };
}

export const kurz = u => ({
  id: u.id, klasse: u.klasse, fach: u.fach, datum: u.datum, thema: u.thema, adresse: adresse(u),
  merkliste: u.merkliste, archiviert: u.archiviert, version: u.versionen[0]?.nr ?? 0, hochgeladen: u.versionen[0]?.am ?? null,
});
