// Oeffentliche Adressen: Unterrichtsseite und die Dateien darunter.
import { adresse, materialien, typ } from './modell.mjs';
import { speicher } from './speicher.mjs';
import { zugang } from './zugang.mjs';
import { ic } from '../../public/icons.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const html = (titel, inhalt, status = 200) => new Response(`<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titel)}</title><link rel="stylesheet" href="/style.css"></head>
<body><main class="board">${inhalt}</main></body></html>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-robots-tag': 'noindex, nofollow' } });
const nichtDa = () => html('Nicht gefunden', '<h1>Hier ist nichts</h1><p>Bitte prüfe, ob die Adresse stimmt.</p>', 404);

export function seiten({ daten, dateien, env }) {
  const sp = speicher(daten, dateien), zu = zugang(daten, env);

  async function unterrichtsseite(req, u, v, fest) {
    const basis = adresse(u, fest ? v.nr : 0), farbe = fachFarbe(u.fachSlug);
    const tag = new Date(u.datum + 'T12:00:00Z').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    const zurueck = await zu.rolle(req) ? `<a class="ib" href="/#/merkliste" title="Zur Merkliste" aria-label="Zur Merkliste">${ic('arrow-left')}</a>` : '';
    const I = { PDF: 'file-text', App: 'app-window', Webseite: 'globe' };
    const kacheln = materialien(v.dateien).map(m => `<div class="tilebox"><a class="tile" style="--f:${farbe}" href="${esc(basis + m.url)}" target="_blank" rel="noopener">${ic(I[m.art])}<b>${esc(m.titel)}</b><span class="muted">${m.art}</span></a>${m.art === 'PDF' ? `<a class="ib" href="${esc(basis + m.url)}?download" title="PDF herunterladen" aria-label="PDF herunterladen">${ic('download')}</a>` : ''}</div>`).join('');
    return html(u.thema, `<div class="bhead"><div><h1>${esc(u.thema)}</h1><p class="muted">${esc(u.klasse)}, ${esc(u.fach)}, ${tag}${fest ? `, Version ${v.nr}` : ''}</p></div><div class="acts tight">${zurueck}<button type="button" class="ib" popovertarget="qr" title="QR-Code zeigen" aria-label="QR-Code zeigen">${ic('qr-code')}</button></div></div>
<div class="tiles">${kacheln || '<p>Hier gibt es nichts zum Öffnen.</p>'}</div>
<div id="qr" popover class="qrpop"><img src="/api/qr?pfad=${encodeURIComponent(basis)}" alt="QR-Code zu dieser Seite" width="320" height="320" loading="lazy"><button type="button" class="btn main" popovertarget="qr" popovertargetaction="hide">Schließen</button></div>`);
  }

  return async req => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('', { status: 405 });
      const url = new URL(req.url);
      const m = /^\/([a-z0-9-]+)\/([a-z0-9-]+)\/(\d{4}-\d{2}-\d{2})-([a-z0-9]{4,6})(?:\/(.*))?$/.exec(url.pathname);
      const u = m && await sp.lies(`${m[1]}/${m[2]}/${m[3]}`);
      if (!u || u.code !== m[4] || !u.versionen.length) return nichtDa();
      if (m[5] === undefined) return Response.redirect(url.origin + adresse(u), 302);

      let rest; try { rest = decodeURIComponent(m[5]).normalize('NFC'); } catch { return nichtDa(); }
      let v = u.versionen[0], fest = false;
      const mv = /^v(\d+)(?:\/(.*))?$/.exec(rest);
      if (mv) {
        v = u.versionen.find(x => x.nr === +mv[1]); fest = true;
        if (!v) return nichtDa();
        if (mv[2] === undefined) return Response.redirect(url.origin + adresse(u, v.nr), 302);
        rest = mv[2];
      }
      if (!rest) return unterrichtsseite(req, u, v, fest);

      const finde = p => v.dateien.find(d => d.pfad === p);
      const datei = rest.endsWith('/') ? finde(rest + 'index.html') ?? finde(rest + 'index.htm') : finde(rest);
      if (!datei) return finde(rest + '/index.html') ? Response.redirect(url.origin + url.pathname + '/' + url.search, 302) : nichtDa();

      const etag = `"${v.upload}-${datei.groesse}"`;
      const h = { 'content-type': typ(datei.pfad), etag, 'cache-control': fest ? 'private, max-age=86400' : 'no-cache', 'accept-ranges': 'bytes', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' };
      if (url.searchParams.has('download')) h['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(datei.pfad.split('/').pop())}`;
      if ((req.headers.get('if-none-match') ?? '').includes(etag)) return new Response(null, { status: 304, headers: h });
      if (!datei.groesse || req.method === 'HEAD') return new Response(null, { headers: h });

      // Safari spielt Ton nur ab, wenn Teilabrufe funktionieren.
      const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '');
      if (r && (r[1] || r[2])) {
        const ende = datei.groesse - 1;
        const von = r[1] ? +r[1] : Math.max(0, datei.groesse - +r[2]), bis = r[1] && r[2] ? Math.min(+r[2], ende) : ende;
        if (von > bis) return new Response(null, { status: 416, headers: { ...h, 'content-range': `bytes */${datei.groesse}` } });
        return new Response(sp.strom(u, v, datei, von, bis), { status: 206, headers: { ...h, 'content-range': `bytes ${von}-${bis}/${datei.groesse}` } });
      }
      return new Response(sp.strom(u, v, datei), { headers: h });
    } catch (e) {
      console.error(e);
      return html('Fehler', '<h1>Das hat nicht geklappt</h1><p>Bitte lade die Seite noch einmal.</p>', 500);
    }
  };
}

function fachFarbe(s) {
  return { mathe: '#2468b4', mathematik: '#2468b4', deutsch: '#c73a35', sachunterricht: '#2f8a4b', musik: '#8a4fa8', kunst: '#d07a12' }[s] ?? '#77848a';
}
