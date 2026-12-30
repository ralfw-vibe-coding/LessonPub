import QRCode from 'qrcode';
import { Fehler, adresse, materialien, pruefeNotiz, pruefePfad, pruefeStunde, pruefeThema } from './modell.mjs';
import { kurz, speicher } from './speicher.mjs';
import { zugang } from './zugang.mjs';
import { anleitung, skript } from './anleitung.mjs';

const json = (wert, status = 200, headers = {}) => Response.json(wert, { status, headers: { 'cache-control': 'no-store', ...headers } });
const text = (t, typ) => new Response(t, { headers: { 'content-type': `${typ}; charset=utf-8`, 'cache-control': 'no-cache' } });

async function felder(req) {
  const t = req.headers.get('content-type') ?? '';
  try {
    if (t.includes('json')) { const j = await req.json(); return j && typeof j === 'object' ? j : {}; }
    if (t.includes('form')) return Object.fromEntries(await req.formData());
  } catch { throw new Fehler(400, 'Der Inhalt der Anfrage ist nicht lesbar.'); }
  return {};
}
const voll = u => ({ ...kurz(u), versionen: u.versionen.map(v => ({
  nr: v.nr, am: v.am, notiz: v.notiz, adresse: adresse(u, v.nr), materialien: materialien(v.dateien),
  dateien: v.dateien.map(({ pfad, groesse }) => ({ pfad, groesse })) })) });

export function api({ daten, dateien, env }) {
  const sp = speicher(daten, dateien), zu = zugang(daten, env);

  const wege = [
    ['GET', '/anleitung', null, r => text(anleitung(r.url.origin), 'text/markdown')],
    ['GET', '/hochladen.sh', null, r => text(skript(r.url.origin), 'text/plain')],
    ['GET', '/qr', null, async r => {
      const p = r.url.searchParams.get('pfad') ?? '';
      if (!p.startsWith('/') || p.startsWith('//') || p.length > 600) throw new Fehler(400, 'pfad muss mit / beginnen, zum Beispiel /1b-26/mathe/2027-01-04-k7x3/uebung/');
      const ziel = new URL(p, r.url.origin).href, o = { margin: 2, errorCorrectionLevel: 'M' };
      return r.url.searchParams.get('format') === 'png'
        ? new Response(await QRCode.toBuffer(ziel, { ...o, width: 800 }), { headers: { 'content-type': 'image/png' } })
        : new Response(await QRCode.toString(ziel, { ...o, type: 'svg' }), { headers: { 'content-type': 'image/svg+xml' } });
    }],

    ['POST', '/anmelden', null, async r => { const a = await zu.anmelden((await felder(r.req)).pin, r.ip); return json({ rolle: a.rolle }, 200, { 'set-cookie': a.cookie }); }],
    ['POST', '/abmelden', null, () => json({ ok: true }, 200, { 'set-cookie': zu.cookie('', 0) })],
    ['GET', '/ich', null, r => json({ rolle: r.rolle })],

    ['GET', '/merkliste', 'unterricht', async () => json((await sp.alle()).filter(u => u.versionen.length && u.merkliste && !u.archiviert).map(kurz))],
    ['GET', '/unterrichte', 'admin', async () => json((await sp.alle()).filter(u => u.versionen.length).map(kurz))],
    ['POST', '/unterrichte', 'admin', async r => { const f = await felder(r.req); return json(kurz(await sp.reserviere(pruefeStunde(f), pruefeThema(f.thema)))); }],
    ['GET', '/unterrichte/:k/:f/:d', 'admin', async r => {
      const u = await sp.lies(r.id); if (!u) throw new Fehler(404, 'Diesen Unterricht gibt es nicht.'); return json(voll(u));
    }],
    ['PATCH', '/unterrichte/:k/:f/:d', 'admin', async r => {
      const f = await felder(r.req);
      for (const b of ['merkliste', 'archiviert']) if (b in f && typeof f[b] !== 'boolean') throw new Fehler(400, `„${b}“ muss true oder false sein.`);
      const thema = 'thema' in f ? pruefeThema(f.thema) : null;
      return json(kurz(await sp.aendere(r.id, u => {
        if ('merkliste' in f) u.merkliste = f.merkliste;
        if ('archiviert' in f) u.archiviert = f.archiviert;
        if (thema) u.thema = thema;
        return u;
      })));
    }],
    ['DELETE', '/unterrichte/:k/:f/:d', 'admin', async r => { await sp.entferne(r.id); return json({ ok: true }); }],
    ['POST', '/klassen/:k/archivieren', 'admin', async r => {
      const us = (await sp.alle()).filter(u => u.klasseSlug === r.p.k && !u.archiviert);
      for (const u of us) await sp.aendere(u.id, x => { x.archiviert = true; return x; });
      return json({ archiviert: us.length });
    }],

    ['POST', '/uploads', 'admin', async r => {
      const f = await felder(r.req);
      const { upload, u } = await sp.beginne(pruefeStunde(f), pruefeThema(f.thema), pruefeNotiz(f.notiz));
      return json({ upload, adresse: adresse(u), url: r.url.origin + adresse(u) }, 201);
    }],
    ['POST', '/uploads/:u/dateien', 'admin', async r => {
      const f = await felder(r.req);
      if (!(f.datei instanceof Blob)) throw new Fehler(400, 'Das Formularfeld „datei“ fehlt.');
      await sp.ladeHoch(r.p.u, pruefePfad(f.pfad), Number(f.teil ?? 0), f.datei);
      return json({ ok: true });
    }],
    ['POST', '/uploads/:u/veroeffentlichen', 'admin', async r => {
      const v = voll(await sp.veroeffentliche(r.p.u)), n = v.versionen[0], o = r.url.origin;
      return json({ url: o + v.adresse, versionUrl: o + n.adresse, version: n.nr, id: v.id,
        materialien: n.materialien.map(m => ({ art: m.art, titel: m.titel, url: o + v.adresse + m.url })) });
    }],
    ['DELETE', '/uploads/:u', 'admin', async r => { await sp.verwirf(r.p.u); return json({ ok: true }); }],

    ['GET', '/einstellungen', 'admin', async () => json(await zu.keyInfo())],
    ['POST', '/einstellungen/key', 'admin', async () => json({ key: await zu.neuerKey() })],
    ['POST', '/einstellungen/pin', 'admin', async r => { const f = await felder(r.req); await zu.neuePin(f.art, f.adminPin, f.neu, r.ip); return json({ ok: true }); }],
  ].map(([m, muster, rolle, fn]) => ({ m, rolle, fn, re: new RegExp('^/api' + muster.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '/?$') }));

  return async (req, ip) => {
    try {
      const url = new URL(req.url);
      const treffer = wege.map(w => ({ w, p: w.re.exec(url.pathname)?.groups, ok: w.re.test(url.pathname) })).filter(t => t.ok);
      if (!treffer.length) throw new Fehler(404, 'Diese Adresse gibt es nicht. Siehe /api/anleitung');
      const t = treffer.find(t => t.w.m === req.method);
      if (!t) throw new Fehler(405, 'Diese Methode geht hier nicht. Siehe /api/anleitung');
      const rolle = await zu.rolle(req);
      if (t.w.rolle && rolle !== 'admin' && rolle !== t.w.rolle)
        throw new Fehler(rolle ? 403 : 401, rolle ? 'Dafür ist die Admin-PIN nötig.' : 'Nicht angemeldet. PIN oder API-Key fehlt oder ist ungültig.');
      const p = { ...t.p };
      return await t.w.fn({ req, url, ip, rolle, p, id: `${p.k}/${p.f}/${p.d}` });
    } catch (e) {
      if (e instanceof Fehler) return json({ fehler: e.message }, e.status);
      console.error(e);
      return json({ fehler: 'Auf dem Server ist etwas schiefgegangen.' }, 500);
    }
  };
}
