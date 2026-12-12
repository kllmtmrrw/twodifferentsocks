// Nur für die Edge Function hq-auth (Header x-hq-secret nötig), nicht für den Browser.
//   POST {action:'login', name, password} -> {uid, name}
//   POST {action:'check', uid}            -> {scopes, name}   (Nutzer aktiv?)
import { checkPassword, json, loadUsers, same, slug } from '../lib/hq.mjs';

export default async (req) => {
  const secret = process.env.HQ_SECRET;
  if (!secret || req.method !== 'POST' || !same(req.headers.get('x-hq-secret') || '', secret)) return json({ error: 'verboten' }, 403);
  const body = await req.json().catch(() => ({}));
  const users = await loadUsers();

  if (body.action === 'login') {
    const u = users.find((x) => x.id === slug(body.name || ''));
    // gleiche Rechenzeit, ob der Name existiert oder nicht
    const ok = u && !u.disabled && checkPassword(String(body.password || ''), u);
    return ok ? json({ uid: u.id, name: u.name }) : json({ error: 'falsch' }, 401);
  }
  if (body.action === 'check') {
    const u = users.find((x) => x.id === body.uid);
    return u && !u.disabled ? json({ scopes: u.scopes, name: u.name }) : json({ error: 'gesperrt' }, 401);
  }
  return json({ error: 'unbekannt' }, 400);
};
