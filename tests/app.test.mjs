import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { api } from '../netlify/lib/api.mjs';
import { seiten } from '../netlify/lib/seiten.mjs';
import { TEIL, htmlKachel, htmlTitel, materialien, slug } from '../netlify/lib/modell.mjs';

function store() {
  const m = new Map();
  const wert = (e, o) => o?.type === 'json' ? JSON.parse(e.v) : o?.type === 'arrayBuffer' ? e.v : e.v;
  const s = {
    m,
    async get(k, o) { const e = m.get(k); return e ? wert(e, o) : null; },
    async getWithMetadata(k, o) { const e = m.get(k); return e ? { data: wert(e, o), etag: e.etag, metadata: e.meta } : null; },
    async getMetadata(k) { const e = m.get(k); return e ? { etag: e.etag, metadata: e.meta } : null; },
    async set(k, v, o = {}) {
      const e = m.get(k);
      if ((o.onlyIfNew && e) || (o.onlyIfMatch && e?.etag !== o.onlyIfMatch)) return { modified: false };
      m.set(k, { v, etag: randomUUID(), meta: o.metadata ?? {} }); return { modified: true };
    },
    setJSON(k, v, o) { return s.set(k, JSON.stringify(v), o); },
    async delete(k) { m.delete(k); },
    async list({ prefix = '' } = {}) { return { blobs: [...m].filter(([k]) => k.startsWith(prefix)).map(([key, e]) => ({ key, etag: e.etag })) }; },
  };
  return s;
}
const O = 'https://test.local';
function aufbau(env = {}) {
  const umgebung = { ADMIN_PIN: '111111', UNTERRICHT_PIN: '222222', API_KEY: 'k'.repeat(24), ...env };
  const d = { daten: store(), dateien: store(), env: n => umgebung[n] };
  const a = api(d), s = seiten(d);
  const ruf = async (methode, pfad, body, h = { authorization: 'Bearer ' + umgebung.API_KEY }, ip = '1.1.1.1') => {
    const form = body instanceof FormData;
    const r = await a(new Request(O + '/api' + pfad, { method: methode, headers: { ...h, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body && JSON.stringify(body) }), ip);
    return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], j: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() };
  };
  const hoch = async (stunde, dateien, notiz) => {
    const b = await ruf('POST', '/uploads', { thema: 'Thema', ...stunde, notiz });
    assert.equal(b.status, 201, JSON.stringify(b.j));
    for (const [pfad, inhalt] of Object.entries(dateien)) {
      const blob = new Blob([inhalt]);
      for (let t = 0; t === 0 || t * TEIL < blob.size; t++) {
        const f = new FormData(); f.set('pfad', pfad); f.set('teil', t); f.set('datei', blob.slice(t * TEIL, (t + 1) * TEIL));
        const r = await ruf('POST', `/uploads/${b.j.upload}/dateien`, f); assert.equal(r.status, 200, JSON.stringify(r.j));
      }
    }
    return { ...(await ruf('POST', `/uploads/${b.j.upload}/veroeffentlichen`)), upload: b.j.upload };
  };
  const seite = (pfad, h = {}) => s(new Request(new URL(pfad, O), { headers: h }));
  return { ruf, hoch, seite, d, umgebung };
}
const S = { klasse: '1b-26', fach: 'Mathe', datum: '2027-01-04' };

test('Namen, Titel, Materialien', () => {
  assert.equal(slug('Sachunterricht Übung ß'), 'sachunterricht-uebung-ss');
  assert.equal(slug('U\u0308bung'), 'uebung');
  assert.equal(htmlTitel('<title>\n Z&auml;hlen &amp; mehr&#33;</title>'), 'Zählen & mehr!');
  const m = materialien(['index.html', 'quiz/index.html', 'quiz/hilfe.html', 'quiz/sub/index.html', 'blatt.pdf', 'stil.css'].map(pfad => ({ pfad, groesse: 1 })));
  assert.deepEqual(m.map(x => [x.art, x.pfad]), [['Webseite', 'index.html'], ['App', 'quiz/'], ['PDF', 'blatt.pdf']]);
});

test('Kacheln per meta-Tag', async () => {
  const M = '<meta name="lessonpub" content="kachel">';
  for (const h of [M, "<META content='kachel' name='lessonpub' />", '<meta name=lessonpub content=kachel>']) assert.ok(htmlKachel(h), h);
  for (const h of [`<!-- ${M} -->`, '<meta name="lessonpub" content="nein">', '<meta name="description" content="kachel">', '']) assert.ok(!htmlKachel(h), h);
  const { ruf, hoch, seite } = aufbau();
  const kacheln = async d => { const { j } = await hoch(S, d); return j.materialien.map(m => m.url.slice(j.url.length)); };
  assert.deepEqual(await kacheln({ 'index.html': M + '<title>Start</title>', 'seite2.html': 'x', 'b.pdf': 'p' }), ['index.html', 'b.pdf']);
  assert.deepEqual(await kacheln({ 'praes.html': M, 'quiz/index.html': M, 'quiz/extra.html': M, 'alt/index.html': 'x', 'alt/c.pdf': 'p' }), ['quiz/extra.html', 'praes.html', 'quiz/']);
  assert.deepEqual(await kacheln({ 'index.html': 'x', 'seite2.html': 'x' }), ['index.html', 'seite2.html']);
  const u = (await ruf('GET', '/unterrichte')).j[0];
  assert.equal((await seite(u.adresse + 'v1/seite2.html')).status, 200);
});

test('Upload, neue Version, alte bleibt erreichbar', async () => {
  const { ruf, hoch, seite } = aufbau();
  const a = await hoch(S, { 'start.html': '<title>Start</title>eins', 'quiz/index.html': 'q', 'Übung ä.pdf': 'pdf' });
  assert.equal(a.j.version, 1);
  const b = await hoch({ ...S, klasse: '1B-26', fach: 'mathe' }, { 'start.html': 'zwei' }, 'neu');
  assert.equal(b.j.version, 2); assert.equal(b.j.url, a.j.url);
  assert.equal(await (await seite(a.j.url + 'start.html')).text(), 'zwei');
  assert.equal(await (await seite(a.j.url + 'v1/start.html')).text(), '<title>Start</title>eins');
  assert.equal((await seite(a.j.url + 'quiz/')).status, 404);
  assert.equal(await (await seite(a.j.url + 'v1/quiz/')).text(), 'q');
  assert.equal((await seite(a.j.url + 'v1/quiz')).headers.get('location'), a.j.url + 'v1/quiz/');
  const pdf = await seite(a.j.url + 'v1/' + encodeURIComponent('U\u0308bung a\u0308.pdf') + '?download');
  assert.equal(pdf.status, 200); assert.match(pdf.headers.get('content-disposition'), /attachment/); assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  const s = await (await seite(a.j.url + 'v1/')).text();
  assert.match(s, /Start/); assert.match(s, /class="tile"[^>]*target="_blank"/); assert.doesNotMatch(s, /Merkliste/);
  assert.equal((await seite(a.j.url.replace(/-\w{4}\/$/, '-zzzz/'))).status, 404);
  assert.equal((await seite(a.j.url.slice(0, -1))).headers.get('location'), a.j.url);
  const l = (await ruf('GET', '/unterrichte')).j;
  assert.equal(l.length, 1); assert.equal(l[0].fach, 'Mathe'); assert.equal(l[0].merkliste, true);
  assert.equal((await ruf('GET', '/unterrichte/' + l[0].id)).j.versionen[0].notiz, 'neu');
});

test('Große Dateien in Teilen, Teilabruf, 304', async () => {
  const { hoch, seite } = aufbau();
  const gross = new Uint8Array(TEIL * 2 + 77).map((_, i) => i * 7 % 251);
  const { j } = await hoch(S, { 'a.mp3': gross, 'leer.css': '' });
  const r = await seite(j.url + 'a.mp3');
  assert.deepEqual(Buffer.compare(Buffer.from(await r.arrayBuffer()), Buffer.from(gross)), 0);
  const t = await seite(j.url + 'a.mp3', { range: `bytes=${TEIL - 5}-${TEIL + 4}` });
  assert.equal(t.status, 206); assert.deepEqual([...new Uint8Array(await t.arrayBuffer())], [...gross.slice(TEIL - 5, TEIL + 5)]);
  const e = await seite(j.url + 'a.mp3', { range: 'bytes=-3' });
  assert.deepEqual([...new Uint8Array(await e.arrayBuffer())], [...gross.slice(-3)]);
  assert.equal((await seite(j.url + 'a.mp3', { range: 'bytes=99999999-' })).status, 416);
  assert.equal((await seite(j.url + 'a.mp3', { 'if-none-match': r.headers.get('etag') })).status, 304);
  assert.equal((await seite(j.url + 'leer.css')).status, 200);
});

test('Reservierte Adresse bleibt und ist unsichtbar bis zum Upload', async () => {
  const { ruf, hoch, seite } = aufbau();
  const r = (await ruf('POST', '/unterrichte', { ...S, thema: 'x' })).j;
  assert.equal((await ruf('GET', '/unterrichte')).j.length, 0);
  assert.equal((await seite(r.adresse)).status, 404);
  assert.equal((await hoch(S, { 'a.html': '1' })).j.url, O + r.adresse);
});

test('Ungültiges wird abgelehnt', async () => {
  const { ruf } = aufbau();
  for (const f of [{ datum: '2027-02-30' }, { datum: '4.1.2027' }, { klasse: '' }, { klasse: 'api' }, { fach: '!!' }, { thema: '' }])
    assert.equal((await ruf('POST', '/uploads', { ...S, thema: 'x', ...f })).status, 400, JSON.stringify(f));
  const { j } = await ruf('POST', '/uploads', { ...S, thema: 'x' });
  assert.equal((await ruf('POST', `/uploads/${j.upload}/veroeffentlichen`)).status, 400);
  const datei = async (pfad, teil = 0, groesse = 1) => { const f = new FormData(); f.set('pfad', pfad); f.set('teil', teil); f.set('datei', new Blob([new Uint8Array(groesse)])); return (await ruf('POST', `/uploads/${j.upload}/dateien`, f)).status; };
  for (const p of ['../a', '/a', 'a//b', '.env', 'a/.git/x', 'v2/a.html', 'a\\b', '']) assert.equal(await datei(p), 400, p);
  assert.equal(await datei('a.pdf', 0, TEIL + 1), 413);
  assert.equal(await datei('a.pdf', 9), 413);
  assert.equal(await datei('a.pdf', 1), 200);   // Teil 0 fehlt
  assert.equal((await ruf('POST', `/uploads/${j.upload}/veroeffentlichen`)).status, 409);
});

test('Archiv, Merkliste, Löschen', async () => {
  const { ruf, hoch, seite, d } = aufbau();
  const { j } = await hoch(S, { 'a.html': '1' });
  await hoch({ ...S, fach: 'Deutsch' }, { 'a.html': '1' });
  const merk = async () => (await ruf('GET', '/merkliste')).j.length;
  assert.equal(await merk(), 2);
  await ruf('PATCH', '/unterrichte/' + j.id, { merkliste: false }); assert.equal(await merk(), 1);
  await hoch(S, { 'a.html': '2' }); assert.equal(await merk(), 1);
  assert.equal((await ruf('POST', '/klassen/1b-26/archivieren')).j.archiviert, 2);
  assert.equal(await merk(), 0);
  assert.equal((await seite(j.url)).status, 200);
  await hoch(S, { 'a.html': '3' });
  assert.equal((await ruf('GET', '/unterrichte/' + j.id)).j.archiviert, false);
  assert.equal((await ruf('PATCH', '/unterrichte/' + j.id, { merkliste: 'ja' })).status, 400);
  assert.equal((await ruf('DELETE', '/unterrichte/' + j.id)).status, 200);
  assert.equal((await seite(j.url)).status, 404);
  assert.equal([...d.dateien.m.keys()].filter(k => k.startsWith(j.id)).length, 0);
});

test('Gleichzeitige Uploads verlieren keine Version', async () => {
  const { ruf, hoch } = aufbau();
  const r = await Promise.all([1, 2, 3].map(i => hoch(S, { 'a.html': String(i) })));
  assert.deepEqual(r.map(x => x.j.version).sort(), [1, 2, 3]);
  assert.equal((await ruf('GET', '/unterrichte')).j.length, 1);
});

test('Rollen, PINs und Key', async () => {
  const { ruf, umgebung } = aufbau();
  const an = (pin, ip) => ruf('POST', '/anmelden', { pin }, {}, ip);
  assert.equal((await ruf('GET', '/unterrichte', null, {})).status, 401);
  assert.equal((await ruf('GET', '/unterrichte', null, { authorization: 'Bearer falsch' })).status, 401);
  assert.equal((await an('999999')).status, 401);
  assert.equal((await an('')).status, 401);
  const u = await an('222222'), a = await an('111111');
  const U = { cookie: u.cookie }, A = { cookie: a.cookie };
  assert.equal(u.j.rolle, 'unterricht'); assert.equal(a.j.rolle, 'admin');
  assert.equal((await ruf('GET', '/merkliste', null, U)).status, 200);
  for (const [m, p] of [['GET', '/unterrichte'], ['POST', '/uploads'], ['POST', '/einstellungen/key'], ['DELETE', '/unterrichte/a/b/c']]) assert.equal((await ruf(m, p, null, U)).status, 403, p);
  assert.equal((await ruf('GET', '/unterrichte', null, { cookie: u.cookie.replace('unterricht.', 'admin.') })).status, 401);
  const pin = (art, adminPin, neu) => ruf('POST', '/einstellungen/pin', { art, adminPin, neu }, A);
  assert.equal((await pin('unterricht', '999999', '333333')).status, 403);
  assert.equal((await pin('unterricht', '111111', '111111')).status, 400);
  assert.equal((await pin('unterricht', '111111', '12')).status, 400);
  assert.equal((await pin('unterricht', '111111', '333333')).status, 200);
  assert.equal((await ruf('GET', '/merkliste', null, U)).status, 401);
  assert.equal((await an('222222')).status, 401); assert.equal((await an('333333')).j.rolle, 'unterricht');
  const k1 = (await ruf('POST', '/einstellungen/key', null, A)).j.key, k2 = (await ruf('POST', '/einstellungen/key', null, A)).j.key;
  assert.equal((await ruf('GET', '/einstellungen', null, A)).j.key, k2);
  assert.equal((await ruf('GET', '/einstellungen', null, { cookie: (await an('333333')).cookie })).status, 403);
  assert.equal((await ruf('GET', '/unterrichte', null, { authorization: 'Bearer ' + k1 })).status, 401);
  assert.equal((await ruf('GET', '/unterrichte', null, { authorization: 'Bearer ' + k2 })).status, 200);
});

test('Neuer Wert im Environment ersetzt eine vergessene PIN', async () => {
  const x = aufbau();
  const A = { cookie: (await x.ruf('POST', '/anmelden', { pin: '111111' }, {})).cookie };
  await x.ruf('POST', '/einstellungen/pin', { art: 'admin', adminPin: '111111', neu: '777777' }, A);
  const env = { ...x.umgebung, ADMIN_PIN: '555555' };
  const a = api({ ...x.d, env: n => env[n] });
  const an = async pin => (await a(new Request(O + '/api/anmelden', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin }) }), '2')).status;
  assert.equal(await an('777777'), 401); assert.equal(await an('555555'), 200);
});

test('Ohne gesetzte PIN kommt niemand hinein; Bremse nach vielen Versuchen', async () => {
  const leer = aufbau({ ADMIN_PIN: undefined, UNTERRICHT_PIN: '' });
  for (const pin of ['', 'undefined', '000000']) assert.equal((await leer.ruf('POST', '/anmelden', { pin }, {})).status, 401);
  const { ruf } = aufbau();
  const st = await Promise.all(Array.from({ length: 12 }, () => ruf('POST', '/anmelden', { pin: '000000' }, {}, '9.9.9.9')));
  assert.ok(st.some(r => r.status === 429));
  assert.equal((await ruf('POST', '/anmelden', { pin: '111111' }, {}, '9.9.9.9')).status, 429);
  assert.equal((await ruf('POST', '/anmelden', { pin: '111111' }, {}, '8.8.8.8')).status, 200);
});

test('QR-Code und Anleitung sind öffentlich', async () => {
  const { ruf } = aufbau();
  assert.match((await ruf('GET', '/qr?pfad=/1b-26/x/', null, {})).j, /<svg/);
  assert.equal((await ruf('GET', '/qr?pfad=//boese.example', null, {})).status, 400);
  assert.match((await ruf('GET', '/anleitung', null, {})).j, /https:\/\/test\.local\/api\/hochladen\.sh/);
});
