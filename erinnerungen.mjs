// Täglicher Erinnerungsdienst für den Jungrinderstall.
// Läuft über GitHub Actions (.github/workflows/erinnerungen.yml), liest die Rinder und Fristen
// aus Firestore und schickt fällige Termine als Push-Benachrichtigung an alle eingeschalteten Geräte.
// Jeder Termin wird nur einmal gemeldet (Sammlung "sent").

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

const sa = JSON.parse(process.env.FIREBASE_SA || '{}');
if (!sa.project_id) {
  console.error('Secret FIREBASE_SA fehlt oder ist ungültig (Anleitung Teil 10).');
  process.exit(1);
}
initializeApp({ credential: cert(sa) });
const db = getFirestore();
const TEST = process.env.TEST === 'true';
const repo = process.env.GITHUB_REPOSITORY || '';
const APP_URL = process.env.APP_URL || (repo ? `https://${repo.split('/')[0].toLowerCase()}.github.io/${repo.split('/')[1]}/` : '');

// Datum "heute" in deutscher Zeit, als JJJJ-MM-TT
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
const addD = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + Math.round(n)); return x.toISOString().slice(0, 10); };
const fd = d => { const p = d.split('-'); return `${p[2]}.${p[1]}.`; };
const EVN = { reif: 'besamungsreif – nach Box 5', tu: 'Trächtigkeitsuntersuchung', um: 'umstallen vor dem Abkalben', kalb: 'Abkalbetermin', brunst: 'Brunst erwartet', rk: 'auf Umrindern achten', wz: 'Wartezeit endet' };

// Belegungsdatum: eingetragenes Datum oder aus den Trächtigkeitswochen zurückgerechnet (wie in der App)
function insd(a) {
  if (a.ins) return a.ins;
  if (a.w != null && a.wd) return addD(a.wd, -a.w * 7);
  return '';
}

const bels = a => (a.bel && a.bel.length ? a.bel : (a.ins ? [{ d: a.ins }] : []));
const lastBel = a => { const b = bels(a); return b.length ? b[b.length - 1].d : ''; };
const lastBr = a => (a.br && a.br.length ? a.br[a.br.length - 1] : '');

// Gleiche Regeln wie events() in index.html
function events(animals, meta) {
  const f = meta.fr, m = meta.m || 16, r = [], t = today;
  if (!f) return r;
  for (const a of animals) {
    if (a.arch) continue;
    if (a.gb && a.box !== 5 && a.tu !== '+') r.push({ a, k: 'reif', d: addD(a.gb, m * 30.44) });
    if (a.box === 5 && a.tu == null && (a.ins || a.since)) r.push({ a, k: 'tu', d: addD(a.ins || a.since, f.tu) });
    if (a.tu === '+') {
      const i = insd(a);
      if (i) { const kd = addD(i, f.tz); r.push({ a, k: 'um', d: addD(kd, -f.um * 7), kd }); r.push({ a, k: 'kalb', d: kd }); }
    }
    if (a.tu !== '+' && f.zy) {
      const b = lastBr(a), l = lastBel(a), fromBel = !!l && (!b || l >= b), base = fromBel ? l : b;
      if (base) {
        let nx = addD(base, f.zy), c = 0;
        while (nx < addD(t, -1) && c < 3) { nx = addD(nx, f.zy); c++; }
        if (nx >= addD(t, -1)) r.push({ a, k: fromBel && c === 0 ? 'rk' : 'brunst', d: nx, n: addD(nx, -Math.min(f.vl, 1)) });
      }
    }
    for (const o of a.no || []) if (o.wz && o.wz >= t) r.push({ a, k: 'wz', d: o.wz, n: o.wz, tx: o.t });
  }
  for (const e of r) { if (!e.n) e.n = addD(e.d, -f.vl); e.key = `${e.a.id}_${e.k}_${e.d}`; }
  return r.sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
}

const [metaSnap, animalSnap, tokenSnap, sentSnap] = await Promise.all([
  db.doc('meta/stall').get(), db.collection('animals').get(), db.collection('tokens').get(), db.collection('sent').get(),
]);
const meta = metaSnap.exists ? metaSnap.data() : {};
const animals = animalSnap.docs.map(d => d.data());
const tokens = tokenSnap.docs.map(d => ({ id: d.id, t: d.data().t })).filter(x => x.t);
const sent = new Set(sentSnap.docs.map(d => d.id));
console.log(`Heute ${today}: ${animals.length} Rinder, ${tokens.length} Geräte, Fristen ${meta.fr ? 'gesetzt' : 'FEHLEN'}`);

let title, body, fresh = [];
if (TEST) {
  title = '🐄 Stall: Test';
  body = 'Die Erinnerungen funktionieren. Fällige Termine kommen ab jetzt jeden Morgen.';
} else {
  if (!meta.fr) { console.log('Keine Fristen festgelegt – nichts zu tun.'); process.exit(0); }
  fresh = events(animals, meta).filter(e => e.n <= today && !sent.has(e.key));
  if (!fresh.length) { console.log('Nichts Neues fällig.'); process.exit(0); }
  title = `🐄 Stall: ${fresh.length} ${fresh.length === 1 ? 'Termin' : 'Termine'}`;
  const lines = fresh.map(e => `${fd(e.d)} ${e.a.tag}: ${EVN[e.k]}${e.k === 'wz' && e.tx ? ` (${String(e.tx).slice(0, 30)})` : ''}${e.d < today ? ' (überfällig)' : ''}`);
  body = lines.slice(0, 6).join('\n') + (lines.length > 6 ? `\n… und ${lines.length - 6} weitere` : '');
}
console.log(title + '\n' + body);

if (!tokens.length) { console.log('Kein Gerät hat Benachrichtigungen eingeschaltet.'); process.exit(TEST ? 1 : 0); }

const res = await getMessaging().sendEachForMulticast({
  tokens: tokens.map(x => x.t),
  notification: { title, body },
  ...(APP_URL ? { webpush: { fcmOptions: { link: APP_URL }, notification: { icon: APP_URL + 'icon-192.png' } } } : {}),
});
console.log(`Gesendet: ${res.successCount} ok, ${res.failureCount} Fehler`);

const batch = db.batch();
res.responses.forEach((r, i) => {
  if (r.success) return;
  const code = r.error?.code || '';
  console.log(`Gerät ${tokens[i].id}: ${code}`);
  if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(code)) batch.delete(db.doc('tokens/' + tokens[i].id));
});
if (res.successCount > 0) for (const e of fresh) batch.set(db.doc('sent/' + e.key), { at: today });
await batch.commit();
if (res.successCount === 0) process.exit(1);
