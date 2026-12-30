// PINs, Sitzungen und API-Key.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { Fehler } from './modell.mjs';

const gleich = (a, b) => { const x = createHash('sha256').update(String(a)).digest(), y = createHash('sha256').update(String(b)).digest(); return timingSafeEqual(x, y); };
const hash = (pin, salz) => scryptSync(String(pin), salz, 32).toString('hex');
const sha = s => createHash('sha256').update(s).digest('hex');
const DAUER = { admin: 12 * 3600, unterricht: 365 * 86400 };
const FENSTER = 10 * 60_000, VERSUCHE = 8;
export const ROLLEN = ['admin', 'unterricht'];

export function zugang(daten, env) {
  const envPin = { admin: env('ADMIN_PIN'), unterricht: env('UNTERRICHT_PIN') };

  async function config() {
    const c = await daten.get('einstellungen', { type: 'json' });
    if (c) return c;
    await daten.setJSON('einstellungen', { geheim: randomBytes(32).toString('hex'), pins: {}, key: null }, { onlyIfNew: true });
    return daten.get('einstellungen', { type: 'json' });
  }
  async function aendere(fn) {
    await config();
    for (let v = 0; v < 6; v++) {
      const r = await daten.getWithMetadata('einstellungen', { type: 'json' });
      if ((await daten.setJSON('einstellungen', fn(r.data), { onlyIfMatch: r.etag })).modified) return;
    }
    throw new Fehler(409, 'Bitte noch einmal versuchen.');
  }

  // Die in der App gesetzte PIN gilt, bis jemand den Wert im Environment aendert.
  function eigene(c, rolle) {
    const p = c.pins[rolle];
    return p && gleich(p.env, hash(envPin[rolle] ?? '', p.salz)) ? p : null;
  }
  function stimmt(c, rolle, pin) {
    const p = eigene(c, rolle);
    return p ? gleich(p.hash, hash(pin, p.salz)) : !!envPin[rolle] && gleich(envPin[rolle], pin);
  }
  // Aendert sich mit der PIN: alte Sitzungen werden dadurch ungueltig.
  const stand = (c, rolle) => sha(eigene(c, rolle)?.hash ?? `env:${envPin[rolle]}`).slice(0, 16);
  const signiere = (c, t) => createHmac('sha256', c.geheim).update(t).digest('hex');

  async function bremse(ip) {
    const wer = sha(ip || '?').slice(0, 20), jetzt = Math.floor(Date.now() / FENSTER), prefix = `versuche/${wer}/`;
    await daten.set(`${prefix}${jetzt}/${randomBytes(6).toString('hex')}`, '1');
    const { blobs } = await daten.list({ prefix });
    const aktuell = blobs.filter(b => b.key.startsWith(`${prefix}${jetzt}/`));
    await Promise.all(blobs.filter(b => !aktuell.includes(b)).map(b => daten.delete(b.key)));
    if (aktuell.length > VERSUCHE) throw new Fehler(429, 'Zu viele Versuche. Bitte in 10 Minuten noch einmal probieren.');
    return () => Promise.all(aktuell.map(b => daten.delete(b.key)));
  }

  return {
    async anmelden(pin, ip) {
      const frei = await bremse(ip), c = await config();
      const rolle = ROLLEN.find(r => stimmt(c, r, String(pin ?? '').trim()));
      if (!rolle) throw new Fehler(401, 'Diese PIN stimmt nicht.');
      await frei();
      const t = `${rolle}.${Math.floor(Date.now() / 1000) + DAUER[rolle]}.${stand(c, rolle)}`;
      return { rolle, cookie: this.cookie(`${t}.${signiere(c, t)}`, DAUER[rolle]) };
    },
    cookie: (wert, sek) => `lp=${wert}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${sek}`,

    async rolle(req) {
      const auth = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim();
      const cookie = /(?:^|;\s*)lp=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1];
      if (!auth && !cookie) return null;
      const c = await config();
      if (auth) {
        const fest = env('API_KEY');
        return (c.key && gleich(c.key.hash, sha(auth))) || (fest?.length >= 20 && gleich(fest, auth)) ? 'admin' : null;
      }
      const [rolle, bis, st, sig] = cookie.split('.');
      if (!ROLLEN.includes(rolle) || !sig || !gleich(sig, signiere(c, `${rolle}.${bis}.${st}`))) return null;
      return +bis > Date.now() / 1000 && st === stand(c, rolle) ? rolle : null;
    },

    async neuePin(rolle, adminPin, neu, ip) {
      if (!ROLLEN.includes(rolle)) throw new Fehler(400, 'Unbekannte PIN-Art.');
      const frei = await bremse(ip), c = await config();
      if (!stimmt(c, 'admin', String(adminPin ?? '').trim())) throw new Fehler(403, 'Die Admin-PIN stimmt nicht.');
      await frei();
      neu = String(neu ?? '').trim();
      if (!/^\d{6,12}$/.test(neu)) throw new Fehler(400, 'Die neue PIN braucht 6 bis 12 Ziffern.');
      if (stimmt(c, ROLLEN.find(r => r !== rolle), neu)) throw new Fehler(400, 'Admin-PIN und Unterrichts-PIN müssen verschieden sein.');
      const salz = randomBytes(16).toString('hex');
      await aendere(c => { c.pins[rolle] = { salz, hash: hash(neu, salz), env: hash(envPin[rolle] ?? '', salz) }; return c; });
    },

    // Der Key wird bewusst lesbar gespeichert: Die Einstellungen setzen ihn in den Beispiel-Prompt ein.
    async neuerKey() {
      const key = 'lp_' + randomBytes(24).toString('base64url');
      await aendere(c => { c.key = { hash: sha(key), klar: key, am: new Date().toISOString() }; return c; });
      return key;
    },
    async keyInfo() { const k = (await config()).key; return { key: k?.klar ?? null, erzeugt: k?.am ?? null, fest: (env('API_KEY')?.length ?? 0) >= 20 }; },
  };
}
