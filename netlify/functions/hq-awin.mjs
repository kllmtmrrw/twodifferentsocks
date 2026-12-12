// Holt die Mein-Wunsch-ist-Zahlen live von der Awin Publisher API.
// Läuft unter /hq/api/awin, also hinter dem HQ-Login (Edge Function hq-auth).
// Env-Variable (nur in Netlify setzen, nie ins Repo):  AWIN_API_TOKEN
const PUBLISHER = '3158791';
const API = 'https://api.awin.com/publishers/' + PUBLISHER;
const TTL = 10 * 60 * 1000;
let cache = null;

const head = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: head });

async function awin(path, token) {
  const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('Awin ' + r.status + ' bei ' + path.split('?')[0]);
  return r.json();
}

const day = (d) => d.toISOString().slice(0, 10);

async function build(token) {
  const rels = ['joined', 'pending', 'rejected', 'suspended'];
  const lists = await Promise.all(
    rels.map((rel) => awin('/programmes?relationship=' + rel, token).catch(() => []))
  );
  const programmes = {};
  rels.forEach((rel, i) => (programmes[rel] = (lists[i] || []).map((p) => p.name).filter(Boolean).sort()));

  const end = new Date();
  const start = new Date(end.getTime() - 30 * 86400000);
  const tx = await awin(
    '/transactions/?startDate=' + day(start) + 'T00%3A00%3A00&endDate=' + day(end) + 'T23%3A59%3A59&timezone=Europe%2FBerlin',
    token
  ).catch(() => []);

  const sum = { pending: 0, approved: 0, paid: 0, declined: 0 };
  const bins = new Array(7).fill(0);
  const span = end.getTime() - start.getTime();
  for (const t of tx) {
    const amt = Number(t.commissionAmount && t.commissionAmount.amount) || 0;
    const st = t.commissionStatus;
    if (st in sum) sum[st] += amt;
    if (st === 'declined') continue;
    const at = new Date(t.transactionDate).getTime();
    const i = Math.min(6, Math.max(0, Math.floor(((at - start.getTime()) / span) * 7)));
    bins[i] += amt;
  }
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    updated: new Date().toISOString(),
    programmes,
    transactions: tx.length,
    commission: {
      total: r2(sum.pending + sum.approved + sum.paid),
      pending: r2(sum.pending),
      approved: r2(sum.approved + sum.paid),
      declined: r2(sum.declined),
      spark: bins.map(r2),
    },
  };
}

export default async () => {
  const token = process.env.AWIN_API_TOKEN;
  if (!token) return json({ error: 'AWIN_API_TOKEN fehlt' }, 503);
  if (cache && Date.now() - cache.at < TTL) return json(cache.data);
  try {
    const data = await build(token);
    cache = { at: Date.now(), data };
    return json(data);
  } catch (e) {
    return json({ error: String(e.message || e).slice(0, 200) }, 502);
  }
};

export const config = { path: '/hq/api/awin' };
