// Nutzerverwaltung des HQ (nur für den Admin). Erreichbar unter /hq/api/users.
// Scopes: "mwi" = ganzes Projekt, "mwi:marketing" = nur ein Team.
import { ADMIN, hashPassword, json, loadUsers, publicUser, readSession, saveUsers, slug } from '../lib/hq.mjs';

const cleanScopes = (s) => (Array.isArray(s) ? [...new Set(s.map(String).filter((x) => /^[a-z0-9]+(:[a-z0-9]+)?$/.test(x)))] : []);

export default async (req) => {
  const secret = process.env.HQ_SECRET;
  if (!secret || readSession(req, secret) !== ADMIN) return json({ error: 'Nur für den Admin' }, 403);

  const users = await loadUsers();
  if (req.method === 'GET') return json(users.map(publicUser));

  const body = req.method === 'DELETE' ? {} : await req.json().catch(() => ({}));
  const id = new URL(req.url).searchParams.get('id') || body.id;

  if (req.method === 'POST') {
    const name = String(body.name || '').trim();
    const pw = String(body.password || '');
    const uid = slug(name);
    if (!uid || uid === ADMIN) return json({ error: 'Name ungültig' }, 400);
    if (pw.length < 8) return json({ error: 'Passwort mindestens 8 Zeichen' }, 400);
    if (users.some((u) => u.id === uid)) return json({ error: 'Name schon vergeben' }, 409);
    users.push({ id: uid, name, ...hashPassword(pw), scopes: cleanScopes(body.scopes), disabled: false, created: new Date().toISOString() });
    await saveUsers(users);
    return json(users.map(publicUser), 201);
  }

  const u = users.find((x) => x.id === id);
  if (!u) return json({ error: 'Nutzer nicht gefunden' }, 404);

  if (req.method === 'PATCH') {
    if (body.scopes !== undefined) u.scopes = cleanScopes(body.scopes);
    if (body.disabled !== undefined) u.disabled = !!body.disabled;
    if (body.password) {
      if (String(body.password).length < 8) return json({ error: 'Passwort mindestens 8 Zeichen' }, 400);
      Object.assign(u, hashPassword(String(body.password)));
    }
    await saveUsers(users);
    return json(users.map(publicUser));
  }
  if (req.method === 'DELETE') {
    await saveUsers(users.filter((x) => x.id !== id));
    return json(users.filter((x) => x.id !== id).map(publicUser));
  }
  return json({ error: 'Methode nicht erlaubt' }, 405);
};

export const config = { path: '/hq/api/users' };
