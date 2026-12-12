// Erledigt-Status der Meldungen. /hq/api/meldungen
//   GET  -> {done: [id, …]}      POST {id, done:boolean}
import { getState, json, setState, whoami } from '../lib/hq.mjs';

export default async (req) => {
  if (!(await whoami(req))) return json({ error: 'Nicht angemeldet' }, 401);
  const done = await getState('done', []);
  if (req.method === 'GET') return json({ done });
  if (req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || '');
    if (!/^[a-z0-9-]{1,60}$/.test(id)) return json({ error: 'ungültige id' }, 400);
    const next = b.done ? [...new Set([...done, id])] : done.filter((x) => x !== id);
    await setState('done', next);
    return json({ done: next });
  }
  return json({ error: 'Methode nicht erlaubt' }, 405);
};

export const config = { path: '/hq/api/meldungen' };
