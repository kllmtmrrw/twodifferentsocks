// Chat mit den Team-Bots (Claude). /hq/api/chat   POST {project, team, messages:[{role,content}], snapshot}
// Env (nur in Netlify): ANTHROPIC_API_KEY · optional HQ_CHAT_MODEL, HQ_CHAT_LIMIT (Aufrufe/Monat, Standard 500)
// Zugriff: Die Function holt /hq/data.json mit dem Cookie des Aufrufers. Was dort nicht steht, darf er nicht fragen.
import { getState, json, setState, whoami } from '../lib/hq.mjs';

const RULES = {
  mwi: 'Projekt „Mein Wunsch ist …“: Bastel-Wunschzettel-App für Kinder. Regeln: keine Partner-Links, keine Preise und keine Werbung im Kinderbereich (nur in der Elternansicht), nur sinnvolles Spielzeug bis 300 €. Händlernamen und Logos nur mit Erlaubnis in Posts/App nennen.',
  vin: 'Projekt VINWEAR: Klamottenlabel mit Auto-Motiven (Shop vinwear.de, Druck über Printful, Zahlung über Stripe).',
};

async function vinwearLive(team) {
  const s = process.env.VINWEAR_ADMIN_SECRET;
  if (!s) return null;
  try {
    const r = await fetch('https://vinwear.de/api/hq/' + team, { headers: { Authorization: 'Bearer ' + s }, signal: AbortSignal.timeout(15000) });
    return r.ok ? JSON.stringify(await r.json()).slice(0, 12000) : null;
  } catch { return null; }
}

export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'Methode nicht erlaubt' }, 405);
  const me = await whoami(req);
  if (!me) return json({ error: 'Nicht angemeldet' }, 401);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json({ error: 'ANTHROPIC_API_KEY fehlt in Netlify' }, 503);

  const b = await req.json().catch(() => ({}));
  const origin = new URL(req.url).origin;
  const data = await fetch(origin + '/hq/data.json', { headers: { cookie: req.headers.get('cookie') || '' } })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const project = data && data.projects.find((p) => p.id === b.project);
  const team = project && project.teams.find((t) => t.id === b.team);
  if (!team || !team.agent) return json({ error: 'Kein Zugriff auf diesen Bereich' }, 403);

  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 2000) }))
    .filter((m) => m.content);
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return json({ error: 'Keine Frage' }, 400);

  // Monatslimit gegen unerwartete Kosten
  const month = 'chat-' + new Date().toISOString().slice(0, 7);
  const used = await getState(month, 0);
  if (used >= Number(process.env.HQ_CHAT_LIMIT || 500)) return json({ error: 'Monatslimit für den Chat erreicht' }, 429);
  await setState(month, used + 1);

  const live = project.id === 'vin' ? await vinwearLive(team.id) : null;
  const system = [
    `Du bist ${team.agent.name}, Teamleitung „${team.name}“ im Projekt „${project.name}“ von Two Different Socks (Einzelunternehmen von Fabian Demmer, nahe Rosenheim).`,
    `Du sprichst mit ${me.name}. Antworte auf Deutsch, per du, kurz und konkret (meist 2–5 Sätze), gern mit kleinen Listen. Kein langes Drumherum.`,
    'Stütze dich NUR auf die Daten unten. Fehlt etwas, sag das offen und erfinde nichts. Passwörter, Zahlungen, AGB und Verträge entscheidet Fabian selbst; du gibst höchstens Empfehlungen.',
    RULES[project.id] || '',
    `Zuständigkeit: ${team.sub || ''}`,
    team.agent.line ? `Letzte Notiz von dir: ${team.agent.line}` : '',
    'Aktueller Stand laut HQ-Ansicht: ' + String(b.snapshot || '').slice(0, 4000),
    live ? 'Live-Bericht aus dem VINWEAR-System (JSON): ' + live : '',
  ].filter(Boolean).join('\n\n');

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.HQ_CHAT_MODEL || 'claude-haiku-5-5', max_tokens: 700, system, messages: msgs }),
      signal: AbortSignal.timeout(25000),
    });
    const out = await r.json();
    if (!r.ok) return json({ error: 'Claude: ' + String((out.error && out.error.message) || r.status).slice(0, 160) }, 502);
    const text = (out.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
    return json({ reply: text || '…', name: team.agent.name });
  } catch (e) {
    return json({ error: 'Chat nicht erreichbar: ' + String(e.message || e).slice(0, 100) }, 502);
  }
};

export const config = { path: '/hq/api/chat' };
