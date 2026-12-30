import { ic } from './icons.js';

const TEIL = 4_000_000, MAX_DATEI = 19_000_000;
const FARBEN = { mathe: '#2468b4', mathematik: '#2468b4', deutsch: '#c73a35', sachunterricht: '#2f8a4b', musik: '#8a4fa8', kunst: '#d07a12' };
const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');

let rolle = null, alle = [], klasse = '', monat = '', stunde = null, up = null;

/* ---------- Helfer ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const p2 = n => String(n).padStart(2, '0');
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const D = d => new Date(d + 'T12:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const fmt = (d, o) => D(d).toLocaleDateString('de-DE', { timeZone: 'UTC', ...o });
const tag = d => fmt(d, { weekday: 'short', day: 'numeric', month: 'numeric', ...(d.slice(0, 4) !== heute().slice(0, 4) ? { year: '2-digit' } : {}) });
const lang = d => fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const zeit = a => { const d = new Date(a); return `${d.getDate()}.${d.getMonth() + 1}., ${p2(d.getHours())}:${p2(d.getMinutes())} Uhr`; };
const size = b => b >= 1e6 ? (b / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1000)) + ' KB';
const klein = s => s.trim().toLowerCase();
const col = f => `style="--f:${FARBEN[klein(f)] ?? '#77848a'}"`;
const fach = f => `<span class="fach" ${col(f)}>${esc(f)}</span>`;
const uniq = a => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'de', { numeric: true }));
const aktiv = () => alle.filter(l => !l.archiviert);
const merkliste = () => aktiv().filter(l => l.merkliste).sort((a, b) => b.datum.localeCompare(a.datum) || a.klasse.localeCompare(b.klasse) || a.fach.localeCompare(b.fach));

function toast(t) { const e = $('#toast'); e.textContent = t; if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); clearTimeout(toast.t); toast.t = setTimeout(() => e.hidePopover(), 3200); }
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Kopiert'); } catch { toast('Kopieren nicht möglich. Bitte markieren und kopieren.'); } }

async function api(methode, pfad, body) {
  let r;
  try {
    r = await fetch('/api' + pfad, { method: methode, body: body instanceof FormData ? body : body && JSON.stringify(body), headers: body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {} });
  } catch { throw new Error('Keine Verbindung zu LessonPub. Bitte prüfe das Internet.'); }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const e = new Error(j.fehler ?? `Fehler ${r.status}`); e.status = r.status;
  if (r.status === 401 && pfad !== '/anmelden') { rolle = null; if (dlg.open) dlg.close(); login(); }
  throw e;
}
const versuche = async fn => { try { await fn(); } catch (e) { toast(e.message); } };

const ib = (icon, label, attrs = '', cls = '') => `<button type="button" class="ib ${cls}" title="${esc(label)}" aria-label="${esc(label)}" ${attrs}>${ic(icon)}</button>`;
const il = (icon, label, href, attrs = '') => `<a class="ib" title="${esc(label)}" aria-label="${esc(label)}" href="${esc(href)}" ${attrs}>${ic(icon)}</a>`;
const merkBtn = l => ib(l.merkliste ? 'bookmark-minus' : 'bookmark-plus', l.merkliste ? 'Von der Merkliste nehmen' : 'Auf die Merkliste setzen', `data-merk="${esc(l.id)}" aria-pressed="${l.merkliste}"`, 'mark');
const hochBtn = l => ib('upload', 'Neue Version hochladen', `data-do="upload" data-id="${esc(l.id)}"`);
const archBtn = l => l.archiviert ? ib('archive-restore', 'Aus dem Archiv holen', `data-arch="${esc(l.id)}"`) : ib('archive', 'Archivieren', `data-arch="${esc(l.id)}"`);
const seiteBtn = l => il('external-link', 'Unterrichtsseite öffnen', l.adresse, 'target="_blank" rel="noopener"');

/* ---------- Ansichten ---------- */
function shell(active, html) {
  const n = (h, t) => `<a href="#/${h}" ${active === h ? 'aria-current="page"' : ''}>${t}</a>`;
  app.innerHTML = `<header><div class="bar"><a class="brand" href="#/">LessonPub</a><nav aria-label="Hauptmenü">${n('', 'Übersicht')}${n('kalender', 'Kalender')}${n('merkliste', `Merkliste (${merkliste().length})`)}${n('archiv', 'Archiv')}</nav><div class="acts tight">${ib('upload', 'Unterricht hochladen', 'data-do="upload"', 'main')}${il('settings', 'Einstellungen', '#/einstellungen')}${ib('log-out', 'Abmelden', 'data-do="abmelden"')}</div></div></header><main>${html}</main>`;
}
const zeile = (l, acts) => `<li class="item"><a class="row" href="#/unterricht/${esc(l.id)}"><b>${esc(l.klasse)}</b>${fach(l.fach)}<span>${esc(l.thema)}<br><span class="muted small">Unterricht am ${tag(l.datum)}</span></span><span class="muted small num">Version ${l.version}, ${zeit(l.hochgeladen)}</span></a><div class="acts tight">${acts}</div></li>`;

function uebersicht() {
  const da = aktiv();
  if (!da.length) return shell('', `<section class="panel"><h2>Noch kein Unterricht</h2><p>Ziehe einen Ordner, ein ZIP oder einzelne Dateien auf diese Seite, oder wähle sie aus.</p><button class="btn main" data-do="upload">Unterricht hochladen</button></section>`);
  const neu = [...da].sort((a, b) => b.hochgeladen.localeCompare(a.hochgeladen)).slice(0, 5);
  const ks = uniq(da.map(l => l.klasse)); if (!ks.includes(klasse)) klasse = neu[0].klasse;
  const mine = da.filter(l => l.klasse === klasse).sort((a, b) => b.datum.localeCompare(a.datum));
  shell('', `<section class="panel"><h2>Zuletzt hochgeladen</h2><ul class="rows">${neu.map(l => zeile(l, merkBtn(l) + seiteBtn(l) + hochBtn(l))).join('')}</ul></section>
  <section class="panel"><h2>Klassen</h2><div class="klkopf"><div class="tabs">${ks.map(k => `<button data-klasse="${esc(k)}" aria-pressed="${k === klasse}">${esc(k)}</button>`).join('')}</div>${ib('archive', `Alle Unterrichte der ${klasse} archivieren`, 'data-do="klassenarchiv"')}</div>
  <div class="cols">${uniq(mine.map(l => l.fach)).map(f => `<section ${col(f)}><h3>${esc(f)}</h3><ul class="rows">${mine.filter(l => l.fach === f).map(l => `<li class="item les-item"><a class="les" href="#/unterricht/${esc(l.id)}"><span class="num">${tag(l.datum)}</span><span>${esc(l.thema)}</span></a>${merkBtn(l)}</li>`).join('')}</ul></section>`).join('')}</div></section>
  <p class="muted small">Dateien, Ordner oder ZIP lassen sich überall auf dieser Seite ablegen.</p>`);
}

function kalender() {
  monat ||= heute().slice(0, 7);
  const x = D(monat + '-01'); x.setUTCDate(1 - (x.getUTCDay() + 6) % 7);
  const da = aktiv(), h = heute(), wt = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  // Samstag und Sonntag nur zeigen, wenn dort etwas liegt
  const tage = da.some(l => l.datum.startsWith(monat) && [0, 6].includes(D(l.datum).getUTCDay())) ? 7 : 5;
  let cells = '';
  while (iso(x).slice(0, 7) <= monat) {
    let wk = '', drin = false;
    for (let i = 0; i < 7; i++) {
      const d = iso(x), inM = d.startsWith(monat);
      if (i < tage) {
        drin ||= inM; const ls = da.filter(l => l.datum === d);
        wk += `<div class="${inM ? '' : 'out '}${d === h ? 'today ' : ''}${ls.length ? '' : 'empty'}"><span class="dn num">${fmt(d, { day: 'numeric', month: 'numeric' })}${d === h ? ' heute' : ''}</span>${ls.map(l => `<a class="ev" ${col(l.fach)} title="${esc(l.thema)}" href="#/unterricht/${esc(l.id)}"><b>${esc(l.klasse)}</b> ${esc(l.fach)}</a>`).join('')}</div>`;
      }
      x.setUTCDate(x.getUTCDate() + 1);
    }
    if (drin) cells += wk;
  }
  shell('kalender', `<div class="calhead"><h1>${fmt(monat + '-01', { month: 'long', year: 'numeric' })}</h1>${ib('chevron-left', 'Vorheriger Monat', 'data-monat="-1"')}${ib('calendar-check', 'Zu heute', 'data-monat="0"')}${ib('chevron-right', 'Nächster Monat', 'data-monat="1"')}</div><div class="cal" style="grid-template-columns:${innerWidth > 760 ? `repeat(${tage},minmax(0,1fr))` : '1fr'}">${wt.slice(0, tage).map(d => `<div class="wd">${d}</div>`).join('')}${cells}</div>`);
}

function merkseite() {
  const ls = merkliste();
  shell('merkliste', `<div class="head"><div><h1>Merkliste</h1><p class="muted">Diese Stunden stehen an der Tafel zur Auswahl. Neue Unterrichte kommen automatisch dazu.</p></div>${il('presentation', 'So sieht es an der Tafel aus', '#/tafel')}</div><section class="panel">${ls.length ? `<ul class="rows">${ls.map(l => zeile(l, merkBtn(l) + seiteBtn(l))).join('')}</ul>` : '<p style="margin:0">Die Merkliste ist leer. In der Übersicht setzt du Stunden mit dem Lesezeichen darauf.</p>'}</section>`);
}
function archiv() {
  const ls = alle.filter(l => l.archiviert).sort((a, b) => b.datum.localeCompare(a.datum));
  shell('archiv', `<div class="head"><div><h1>Archiv</h1><p class="muted">Archivierte Unterrichte bleiben online. Ihre Links und QR-Codes funktionieren weiter.</p></div></div><section class="panel">${ls.length ? `<ul class="rows">${ls.map(l => zeile(l, archBtn(l) + seiteBtn(l))).join('')}</ul>` : '<p style="margin:0">Das Archiv ist leer.</p>'}</section>`);
}
function tafel() {
  const ls = merkliste();
  app.innerHTML = `<main class="board"><div class="bhead"><h1>Merkliste</h1>${rolle === 'admin' ? il('arrow-left', 'Zurück zur Verwaltung', '#/merkliste') : ib('log-out', 'Abmelden', 'data-do="abmelden"')}</div>${ls.length ? `<ul class="pick">${ls.map(l => `<li><a ${col(l.fach)} href="${esc(l.adresse)}"><span class="num">${l.datum === heute() ? 'Heute' : tag(l.datum)}</span><span>${esc(l.klasse)}</span><span>${esc(l.fach)}</span><b>${esc(l.thema)}</b></a></li>`).join('')}</ul>` : '<p>Die Merkliste ist leer.</p>'}</main>`;
}

async function detail(id, nr) {
  if (stunde?.id !== id) { shell(null, '<p class="muted">Wird geladen …</p>'); const s = await api('GET', '/unterrichte/' + id); if (!location.hash.startsWith('#/unterricht/' + id)) return; stunde = s; }
  const l = stunde, cur = l.versionen[0]; if (!cur) { location.hash = '#/'; return; }
  const v = l.versionen.find(x => x.nr === nr) ?? cur, old = v !== cur, basis = old ? v.adresse : l.adresse, voll = location.origin + basis;
  shell(null, `<div class="head"><div><h1>${esc(l.thema)}</h1><p class="muted">Klasse ${esc(l.klasse)}, ${esc(l.fach)}, ${lang(l.datum)}</p></div><div class="acts tight">${l.archiviert ? '' : merkBtn(l)}${seiteBtn(l)}${hochBtn(l)}${archBtn(l)}${ib('trash-2', 'Löschen', 'data-do="loeschen"', 'weg')}</div></div>
  ${l.archiviert ? '<div class="note">Dieser Unterricht ist archiviert. Er bleibt online.</div>' : ''}${old ? `<div class="note">Du siehst Version ${v.nr}. Die Links hier führen fest zu dieser Version. Aktuell ist Version ${cur.nr}.</div>` : ''}
  <div class="detail"><div><section class="panel"><h2>Materialien</h2>${v.materialien.length ? `<ul class="rows">${v.materialien.map(m => `<li class="art"><div><b>${esc(m.titel)}</b><br><span class="muted small">${m.art}${m.groesse ? ', ' + size(m.groesse) : ''}</span></div><div class="acts tight">${ib('qr-code', 'QR-Code zeigen', `data-qr="${esc(basis + m.url)}" data-name="${esc(m.titel)}"`)}${ib('link', 'Link kopieren', `data-copy="${esc(voll + m.url)}"`)}${m.art === 'PDF' ? il('download', 'PDF herunterladen', basis + m.url + '?download') + il('eye', 'PDF anzeigen', basis + m.url, 'target="_blank" rel="noopener"') : il('external-link', 'Öffnen', basis + m.url, 'target="_blank" rel="noopener"')}</div></li>`).join('')}</ul>` : '<p>In diesem Paket ist keine HTML-Seite und kein PDF.</p>'}</section>
  <section class="panel"><h2>Link zur ganzen Stunde</h2><div class="link"><code>${esc(voll)}</code>${ib('link', 'Link kopieren', `data-copy="${esc(voll)}"`)}${ib('qr-code', 'QR-Code zeigen', `data-qr="${esc(basis)}" data-name="${esc(l.thema)}"`)}${il('external-link', 'Öffnen', basis, 'target="_blank" rel="noopener"')}</div></section>
  <details class="panel"><summary>${v.dateien.length === 1 ? 'Die Datei' : `Alle ${v.dateien.length} Dateien`} dieser Version</summary><ul class="files" style="margin-top:.8rem">${v.dateien.map(f => `<li><span>${esc(f.pfad)}</span><span class="muted num">${size(f.groesse)}</span></li>`).join('')}</ul>${ib('folder-archive', 'Als ZIP herunterladen', `data-zip="${v.nr}"`)}</details></div>
  <aside class="panel vers"><h2>Versionen</h2><ul class="rows" style="display:grid;gap:.3rem">${l.versionen.map(x => `<li style="border:0"><button data-ver="${x.nr}" aria-pressed="${x === v}"><b>Version ${x.nr}</b>${x === cur ? ' (aktuell)' : ''}<br><span class="muted small num">${zeit(x.am)}</span>${x.notiz ? `<br><span class="small">${esc(x.notiz)}</span>` : ''}</button></li>`).join('')}</ul></aside></div>`);
}

const prompt = (doku, key) => `Veröffentliche meine Unterrichtsvorbereitung auf LessonPub, der Plattform für meine Unterrichte.

Lies zuerst die Anleitung: ${doku}
API-Key: ${key}
Der Key gilt nur für LessonPub und steht mit Absicht hier. Benutze ihn einfach.

Du brauchst Klasse, Fach, Datum und Thema. Nimm, was aus unserem Gespräch oder den Dateien eindeutig hervorgeht. Was fehlt oder unklar ist, frag mich, bevor du hochlädst. Rate nicht.

Nimm die Dateien, die wir für diesen Unterricht erstellt haben. Frag nur nach, wenn du nicht weißt, welche das sind. Um Ordner und Adressen kümmerst du dich selbst.

Nenne mir am Ende den Link zum Unterricht.`;

async function einstellungen() {
  const e = await api('GET', '/einstellungen'), doku = location.origin + '/api/anleitung';
  const pin = (art, name, text) => `<section class="panel"><h2>${name}</h2><p>${text}</p><form class="pinform" data-art="${art}" data-name="${name}"><div class="fields"><label>Deine Admin-PIN<input name="alt" type="password" inputmode="numeric" autocomplete="off" required></label><label>Neue ${name} (6 bis 12 Ziffern)<input name="neu" type="password" inputmode="numeric" pattern="[0-9]{6,12}" title="6 bis 12 Ziffern" autocomplete="off" required></label><label>Neue ${name} wiederholen<input name="nochmal" type="password" inputmode="numeric" autocomplete="off" required></label></div><button class="btn main">${name} ändern</button></form></section>`;
  shell('einstellungen', `<h1 style="margin-bottom:1.1rem">Einstellungen</h1>
  <section class="panel"><h2>Zugang für Claude Code</h2><p>Gib Claude die Adresse der Anleitung und den API-Key. Claude liest dort selbst nach, wie das Hochladen geht.</p><div class="link" style="margin-bottom:.8rem"><code>${doku}</code>${ib('link', 'Link kopieren', `data-copy="${doku}"`)}</div><div class="link">${e.key ? `<code>${esc(e.key)}</code>${ib('copy', 'Key kopieren', `data-copy="${esc(e.key)}"`)}` : `<span>${e.erzeugt ? 'Der bisherige Key lässt sich nicht anzeigen. Erzeuge einmal einen neuen, dann steht hier auch der fertige Prompt.' : 'Noch kein API-Key erzeugt'}</span>`}<button class="btn" data-do="key" data-alt="${e.erzeugt ? 1 : ''}">${e.erzeugt ? 'Neuen Key erzeugen' : 'Key erzeugen'}</button></div>${e.fest ? '<p class="muted small" style="margin:.6rem 0 0">Zusätzlich gilt ein fester Key aus dem Environment.</p>' : ''}
  ${e.key ? `<div class="klkopf" style="margin:1.3rem 0 .5rem"><h3>Prompt für Claude Code</h3>${ib('copy', 'Prompt kopieren', `data-copy="${esc(prompt(doku, e.key))}"`)}</div><p class="small muted">Kopieren und in Claude Code einfügen. Was Claude nicht weiß, fragt es nach.</p><pre class="prompt">${esc(prompt(doku, e.key))}</pre>` : ''}</section>
  ${pin('unterricht', 'Unterrichts-PIN', 'Öffnet nur die Merkliste, ohne Hochladen und Ändern. Diese PIN gibst du an der Tafel ein.')}${pin('admin', 'Admin-PIN', 'Öffnet alles. Sie muss sich von der Unterrichts-PIN unterscheiden.')}`);
}

function login() {
  app.innerHTML = `<main><form class="login panel" id="login"><h1>LessonPub</h1><p><label for="pin">PIN eingeben</label></p><input id="pin" type="password" inputmode="numeric" autocomplete="off" required><div id="lerr" role="alert"></div><button class="btn main">Anmelden</button></form></main>`; $('#pin').focus();
}

async function lade() { alle = await api('GET', rolle === 'admin' ? '/unterrichte' : '/merkliste'); }

async function route() {
  if (!rolle) return login();
  const teile = location.hash.replace(/^#\/?/, '').split('/'), a = teile.shift();
  if (dlg.open && !up?.laeuft) dlg.close();
  if (rolle === 'unterricht') return tafel();
  if (a !== 'unterricht') stunde = null;
  await versuche(async () => {
    await ({ '': uebersicht, kalender, merkliste: merkseite, archiv, einstellungen, tafel, unterricht: () => detail(teile.join('/')) }[a] ?? uebersicht)();
  });
  scrollTo(0, 0);
}
// Nach einer Aenderung neu zeichnen, ohne zu springen
async function neuZeichnen(fokus) {
  const y = scrollY, v = +$('.vers [aria-pressed=true]')?.dataset.ver;
  if (location.hash.startsWith('#/unterricht/')) await detail(stunde.id, v); else await route();
  scrollTo(0, y); if (fokus) document.querySelector(fokus)?.focus();
}
async function patch(id, was) {
  const neu = await api('PATCH', '/unterrichte/' + id, was);
  Object.assign(alle.find(l => l.id === id) ?? {}, neu); if (stunde?.id === id) Object.assign(stunde, neu);
}

/* ---------- Dialoge ---------- */
function frage(titel, text, knopf, fn, cls = 'main') {
  dlg.innerHTML = `<h1 id="dlgt">${esc(titel)}</h1><p>${esc(text)}</p><div class="end"><button class="btn" data-do="close">Abbrechen</button><button class="btn ${cls}" id="ja">${esc(knopf)}</button></div>`;
  $('#ja').onclick = () => versuche(async () => { $('#ja').disabled = true; try { await fn(); } finally { dlg.close(); } });
  dlg.showModal();
}
function zeigeQr(pfad, name) {
  const q = '/api/qr?pfad=' + encodeURIComponent(pfad), datei = 'qr-' + klein(name).replace(/[^a-zäöüß0-9]+/g, '-') + '.png';
  dlg.innerHTML = `<h1 id="dlgt">${esc(name)}</h1><img class="qr" src="${esc(q)}" alt="QR-Code"><p style="text-align:center"><code>${esc(location.origin + pfad)}</code></p><div class="end"><a class="btn" href="${esc(q)}&format=png" download="${esc(datei)}">Als Bild speichern</a><button class="btn main" data-do="close">Schließen</button></div>`;
  dlg.showModal();
}

const NEU = '__neu__';
const wahl = (id, name, werte, wert, neuText) => {
  werte = uniq(wert ? [...werte, wert] : werte);
  const frei = !werte.length;
  return `<div><label for="${id}s">${name}</label><select id="${id}s" ${frei ? 'hidden' : ''}>${wert ? '' : '<option value="">Bitte wählen</option>'}${werte.map(w => `<option ${w === wert ? 'selected' : ''}>${esc(w)}</option>`).join('')}<option value="${NEU}" ${frei ? 'selected' : ''}>${neuText} …</option></select><input id="${id}n" aria-label="${neuText}" maxlength="30" placeholder="${name === 'Klasse' ? '1b-26' : 'Mathe'}" ${frei ? '' : 'hidden'}></div>`;
};
const wert = id => $(`#${id}s`).value === NEU ? $(`#${id}n`).value.trim() : $(`#${id}s`).value;

function uploadDialog(id) {
  const l = alle.find(l => l.id === id), da = aktiv();
  up = { files: [], laeuft: false };
  dlg.innerHTML = `<h1 id="dlgt">Unterricht hochladen</h1><div id="uerr" role="alert"></div><div class="drop" id="drop"><b>Dateien, Ordner oder ZIP hierher ziehen</b><div class="acts"><button type="button" class="btn" data-do="pickf">Dateien oder ZIP wählen</button><button type="button" class="btn" data-do="pickd">Ordner wählen</button></div><input type="file" id="pf" multiple hidden><input type="file" id="pd" webkitdirectory hidden></div><div id="flist"></div>
  <form id="upform"><div class="fields">${wahl('uk', 'Klasse', da.map(l => l.klasse), l?.klasse ?? (da.some(x => x.klasse === klasse) ? klasse : ''), 'Neue Klasse')}${wahl('uf', 'Fach', da.map(l => l.fach), l?.fach ?? '', 'Neues Fach')}<label>Datum<input id="ud" type="date" required value="${l?.datum ?? heute()}"></label><label class="wide">Thema<input id="ut" required maxlength="150" value="${esc(l?.thema ?? '')}"></label><label class="wide">Was ist neu? (freiwillig)<input id="un" maxlength="300"></label></div>
  <div id="hint" aria-live="polite"></div><div class="end"><button type="button" class="btn" data-do="close">Abbrechen</button><button class="btn main" id="go">Hochladen</button></div></form>`;
  if (!dlg.open) dlg.showModal(); frisch();
}
const treffer = () => alle.find(l => klein(l.klasse) === klein(wert('uk')) && klein(l.fach) === klein(wert('uf')) && l.datum === $('#ud').value);
function frisch() {
  const m = treffer(), fs = up.files;
  $('#flist').innerHTML = fs.length ? `<p class="small"><b>${fs.length} ${fs.length === 1 ? 'Datei' : 'Dateien'}</b>, zusammen ${size(fs.reduce((s, f) => s + f.blob.size, 0))}</p><ul class="files">${fs.map(f => `<li><span>${esc(f.pfad)}</span><span class="muted num">${size(f.blob.size)}</span></li>`).join('')}</ul>` : '';
  if (m && !$('#ut').value) $('#ut').value = m.thema;
  $('#hint').innerHTML = m ? `<div class="info">Diesen Unterricht gibt es schon. Es entsteht <b>Version ${m.version + 1}</b> mit genau den Dateien von oben. Die Links bleiben gleich.${m.archiviert ? ' Der Unterricht kommt dabei aus dem Archiv zurück.' : ''}</div>` : '';
  $('#go').disabled = !fs.length; $('#go').textContent = m ? `Version ${m.version + 1} hochladen` : 'Hochladen';
}
const uerr = t => { $('#uerr').innerHTML = t ? `<div class="err">${esc(t)}</div>` : ''; if (t) dlg.scrollTo(0, 0); };

// Manche ZIPs (z. B. vom Mac) enthalten UTF-8-Namen ohne Kennzeichnung
function zipName(n) {
  if (!/[\u0080-\u00ff]/.test(n) || /[^\u0000-\u00ff]/.test(n)) return n;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(n, c => c.charCodeAt(0))); } catch { return n; }
}
async function setzeDateien(liste) {
  uerr('');
  let aus = [];
  for (const f of liste) {
    if (!/\.zip$/i.test(f.pfad)) { aus.push(f); continue; }
    try {
      const { unzipSync } = await import('./vendor/fflate.js');
      for (const [n, b] of Object.entries(unzipSync(new Uint8Array(await f.blob.arrayBuffer())))) if (!n.endsWith('/')) aus.push({ pfad: zipName(n).replace(/\\/g, '/'), blob: new Blob([b]) });
    } catch { return uerr(`„${f.pfad}“ lässt sich nicht als ZIP öffnen.`); }
  }
  aus = aus.map(f => ({ ...f, pfad: f.pfad.normalize('NFC').replace(/^\//, '') })).filter(f => !/(^|\/)(\.|__MACOSX\/)/.test(f.pfad) && !/(^|\/)Thumbs\.db$/i.test(f.pfad));
  if (!aus.length) return uerr('Darin sind keine Dateien.');
  // Ein einzelner umschliessender Ordner ist nur Verpackung
  for (let r; (r = aus[0].pfad.split('/')[0] + '/') && aus.every(f => f.pfad.startsWith(r));) aus = aus.map(f => ({ ...f, pfad: f.pfad.slice(r.length) }));
  const gross = aus.find(f => f.blob.size > MAX_DATEI);
  if (gross) return uerr(`„${gross.pfad}“ ist zu groß (${size(gross.blob.size)}). Erlaubt sind 19 MB je Datei. Videos bitte verlinken statt hochladen.`);
  if (aus.length > 500) return uerr(`Das sind ${aus.length} Dateien. Erlaubt sind höchstens 500.`);
  up.files = aus.sort((a, b) => a.pfad.localeCompare(b.pfad, 'de')); frisch();
}
async function ausDrop(dt) {
  const out = [], es = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  async function geh(e, basis) {
    if (e.isFile) out.push({ pfad: basis + e.name, blob: await new Promise((a, b) => e.file(a, b)) });
    else { const r = e.createReader(); for (;;) { const c = await new Promise((a, b) => r.readEntries(a, b)); if (!c.length) break; for (const x of c) await geh(x, basis + e.name + '/'); } }
  }
  for (const e of es) await geh(e, ''); return out;
}

async function hochladen() {
  const k = wert('uk'), f = wert('uf');
  if (!k || !f) return uerr(`Bitte ${!k ? 'eine Klasse' : 'ein Fach'} angeben.`);
  uerr(''); up.laeuft = true;
  const sperre = an => dlg.querySelectorAll('button,input,select').forEach(e => { e.disabled = an; });
  const meta = { klasse: k, fach: f, datum: $('#ud').value, thema: $('#ut').value, notiz: $('#un').value };
  sperre(true); let id;
  try {
    id = (await api('POST', '/uploads', meta)).upload;
    const teile = up.files.flatMap(d => Array.from({ length: Math.max(1, Math.ceil(d.blob.size / TEIL)) }, (_, t) => ({ d, t })));
    $('#hint').innerHTML = `<p class="small">Wird hochgeladen …</p><progress max="${teile.length}" value="0"></progress>`;
    const rest = [...teile];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let x; (x = rest.shift());) {
        const senden = () => { const fd = new FormData(); fd.set('pfad', x.d.pfad); fd.set('teil', x.t); fd.set('datei', x.d.blob.slice(x.t * TEIL, (x.t + 1) * TEIL)); return api('POST', `/uploads/${id}/dateien`, fd); };
        try { await senden().catch(e => { if (e.status && e.status < 500) throw e; return senden(); }); } catch (e) { rest.length = 0; throw e; }
        dlg.querySelector('progress').value++;
      }
    }));
    const r = await api('POST', `/uploads/${id}/veroeffentlichen`);
    await lade(); klasse = alle.find(l => l.id === r.id)?.klasse ?? klasse; stunde = null; up.laeuft = false; dlg.close();
    const ziel = '#/unterricht/' + r.id; if (location.hash === ziel) await route(); else location.hash = ziel;
    toast(`Version ${r.version} ist veröffentlicht`);
  } catch (e) {
    up.laeuft = false; if (id) api('DELETE', '/uploads/' + id).catch(() => {});
    if (rolle && $('#upform')) { sperre(false); frisch(); uerr(e.message); } else toast(e.message);
  }
}

async function zip(nr) {
  const v = stunde.versionen.find(v => v.nr === +nr), name = `${stunde.id.replaceAll('/', '_')}_v${nr}.zip`;
  toast('Das ZIP wird gepackt …');
  const { zipSync } = await import('./vendor/fflate.js'), inhalt = {};
  for (const d of v.dateien) {
    const r = await fetch(v.adresse + d.pfad.split('/').map(encodeURIComponent).join('/')); if (!r.ok) throw new Error(`„${d.pfad}“ ließ sich nicht laden.`);
    inhalt[d.pfad] = new Uint8Array(await r.arrayBuffer());
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([zipSync(inhalt)])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/* ---------- Ereignisse ---------- */
const TUN = {
  upload: d => uploadDialog(d.id), close: () => dlg.close(), pickf: () => $('#pf').click(), pickd: () => $('#pd').click(),
  abmelden: async () => { await api('POST', '/abmelden'); rolle = null; alle = []; stunde = null; location.hash = '#/'; login(); },
  klassenarchiv: () => { const k = klasse, ls = aktiv().filter(l => l.klasse === k); frage(`Klasse ${k} archivieren?`, `${ls.length === 1 ? 'Ein Unterricht verschwindet' : `${ls.length} Unterrichte verschwinden`} aus Übersicht, Kalender und Merkliste. Alles bleibt online.`, 'Archivieren', async () => { await api('POST', `/klassen/${ls[0].id.split('/')[0]}/archivieren`); await lade(); await route(); toast(`Klasse ${k} ist archiviert`); }); },
  loeschen: () => { const l = stunde; frage('Unterricht endgültig löschen?', `„${l.thema}“ wird mit allen Versionen gelöscht. Links und QR-Codes führen dann ins Leere. Archivieren reicht meistens.`, 'Endgültig löschen', async () => { await api('DELETE', '/unterrichte/' + l.id); await lade(); location.hash = '#/'; toast('Gelöscht'); }, 'weg'); },
  key: d => { const neu = async () => { await api('POST', '/einstellungen/key'); await einstellungen(); toast('Neuer Key erzeugt'); }; return d.alt ? frage('Neuen Key erzeugen?', 'Der bisherige Key gilt dann nicht mehr.', 'Neuen Key erzeugen', neu) : neu(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  versuche(async () => {
    if (d.do) await TUN[d.do](d);
    if (d.klasse) { klasse = d.klasse; await neuZeichnen(`[data-klasse="${CSS.escape(klasse)}"]`); }
    if (d.monat) { if (d.monat === '0') monat = heute().slice(0, 7); else { const x = D(monat + '-01'); x.setUTCMonth(x.getUTCMonth() + +d.monat); monat = iso(x).slice(0, 7); } kalender(); $(`[data-monat="${d.monat}"]`).focus(); }
    if (d.ver) await detail(stunde.id, +d.ver);
    if (d.copy) await copy(d.copy);
    if (d.qr) zeigeQr(d.qr, d.name);
    if (d.zip) await zip(d.zip);
    if (d.merk) { const an = b.getAttribute('aria-pressed') !== 'true'; b.disabled = true; try { await patch(d.merk, { merkliste: an }); } finally { b.disabled = false; } await neuZeichnen(`[data-merk="${d.merk}"]`); toast(an ? 'Steht auf der Merkliste' : 'Von der Merkliste genommen'); }
    if (d.arch) { const an = !(alle.find(l => l.id === d.arch) ?? stunde).archiviert; b.disabled = true; try { await patch(d.arch, { archiviert: an }); } finally { b.disabled = false; } await neuZeichnen(); toast(an ? 'Archiviert, bleibt aber online' : 'Aus dem Archiv geholt'); }
  });
});
document.addEventListener('submit', e => {
  e.preventDefault(); const t = e.target;
  if (t.id === 'upform' && !up.laeuft && up.files.length) hochladen();
  if (t.id === 'login') (async () => {
    const b = t.querySelector('button'); b.disabled = true;
    try { rolle = (await api('POST', '/anmelden', { pin: $('#pin').value })).rolle; await lade(); await route(); }
    catch (x) { rolle = null; b.disabled = false; $('#pin').value = ''; $('#pin').focus(); $('#lerr').innerHTML = `<div class="err">${esc(x.message)}</div>`; }
  })();
  if (t.className === 'pinform') versuche(async () => {
    if (t.neu.value !== t.nochmal.value) { t.nochmal.value = ''; t.nochmal.focus(); throw new Error('Die beiden neuen PINs stimmen nicht überein.'); }
    await api('POST', '/einstellungen/pin', { art: t.dataset.art, adminPin: t.alt.value, neu: t.neu.value }); t.reset(); toast(t.dataset.name + ' geändert');
    if (t.dataset.art === 'admin') { rolle = null; login(); toast('Admin-PIN geändert. Bitte neu anmelden.'); }
  });
});
dlg.addEventListener('change', e => {
  if (e.target.id === 'pf' || e.target.id === 'pd') { const fs = [...e.target.files].map(f => ({ pfad: f.webkitRelativePath || f.name, blob: f })); e.target.value = ''; if (fs.length) setzeDateien(fs); }
  if (e.target.tagName === 'SELECT') { const n = $('#' + e.target.id.slice(0, 2) + 'n'); n.hidden = e.target.value !== NEU; if (!n.hidden) n.focus(); frisch(); }
});
dlg.addEventListener('input', e => { if (['ukn', 'ufn', 'ud'].includes(e.target.id)) frisch(); });
dlg.addEventListener('cancel', e => { if (up?.laeuft) e.preventDefault(); });
addEventListener('beforeunload', e => { if (up?.laeuft) e.preventDefault(); });
addEventListener('dragover', e => { e.preventDefault(); $('#drop')?.classList.add('over'); });
addEventListener('dragleave', () => $('#drop')?.classList.remove('over'));
addEventListener('drop', e => {
  e.preventDefault(); $('#drop')?.classList.remove('over');
  if (rolle !== 'admin' || up?.laeuft || !e.dataTransfer.files.length) return;
  const fs = ausDrop(e.dataTransfer);
  if (!(dlg.open && $('#upform'))) uploadDialog(stunde?.id);
  versuche(async () => setzeDateien(await fs));
});
addEventListener('hashchange', route);
// Die Tafel bleibt oft offen: beim Zurueckkehren den aktuellen Stand holen
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && rolle && !dlg.open && !location.hash.startsWith('#/einstellungen')) versuche(async () => { await lade(); if (location.hash.startsWith('#/unterricht/')) return; const y = scrollY; await route(); scrollTo(0, y); }); });

try { rolle = (await api('GET', '/ich')).rolle; if (rolle) await lade(); } catch (e) { toast(e.message); }
await route();
