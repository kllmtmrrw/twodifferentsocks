// Holt die Live-Berichte der 8 VINWEAR-Teams. Läuft unter /hq/api/vinwear (hinter dem HQ-Login).
// Env-Variable (nur in Netlify): VINWEAR_ADMIN_SECRET = derselbe Wert wie ADMIN_SECRET im VINWEAR-Projekt.
const BASE = 'https://vinwear.de/api/hq/';
const TEAMS = ['vertrieb', 'design', 'produktion', 'logistik', 'buchhaltung', 'marketing', 'it', 'backoffice'];
const TTL = 5 * 60 * 1000;
let cache = null;

const head = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: head });

export default async () => {
  const secret = process.env.VINWEAR_ADMIN_SECRET;
  if (!secret) return json({ error: 'VINWEAR_ADMIN_SECRET fehlt' }, 503);
  if (cache && Date.now() - cache.at < TTL) return json(cache.data);

  const out = {};
  await Promise.all(
    TEAMS.map(async (t) => {
      try {
        const r = await fetch(BASE + t, { headers: { Authorization: 'Bearer ' + secret }, signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        out[t] = {
          level: d.level,
          headline: d.headline,
          kpis: (d.kpis || []).slice(0, 4).map((k) => [k.label, k.value]),
          spark: d.spark && Array.isArray(d.spark.values) ? { label: d.spark.label, values: d.spark.values } : null,
        };
      } catch (e) {
        out[t] = { error: String(e.message || e).slice(0, 80) };
      }
    })
  );
  if (Object.values(out).every((x) => x.error)) return json({ error: 'VINWEAR nicht erreichbar oder Schlüssel falsch' }, 502);
  const data = { updated: new Date().toISOString(), teams: out };
  cache = { at: Date.now(), data };
  return json(data);
};

export const config = { path: '/hq/api/vinwear' };
