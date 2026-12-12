// Gemeinsame Helfer für die HQ-Functions: Cookie prüfen, Nutzer lesen/schreiben, Passwörter hashen.
import { getStore } from '@netlify/blobs';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'hq_session';
export const ADMIN = 'admin';

export const hmac = (secret, data) => createHmac('sha256', secret).update(data).digest('hex');
export const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// Cookie-Format: <ablauf>.<uid>.<signatur>
export function sign(secret, uid, days = 30) {
  const exp = String(Date.now() + days * 86400000);
  return `${exp}.${uid}.${hmac(secret, `hq:${exp}:${uid}`)}`;
}
export function readSession(req, secret) {
  const raw = req.headers.get('cookie') || '';
  const hit = raw.split(';').map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='));
  if (!hit) return null;
  const [exp, uid, sig] = decodeURIComponent(hit.slice(COOKIE.length + 1)).split('.');
  if (!exp || !uid || !sig || Number(exp) < Date.now()) return null;
  return same(sig, hmac(secret, `hq:${exp}:${uid}`)) ? uid : null;
}

const store = () => getStore({ name: 'hq-users', consistency: 'strong' });
export const loadUsers = async () => (await store().get('users', { type: 'json' })) || [];
export const saveUsers = (users) => store().setJSON('users', users);

export function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(pw, salt, 32).toString('hex') };
}
export const checkPassword = (pw, u) => same(scryptSync(pw, u.salt, 32).toString('hex'), u.hash);

export const publicUser = (u) => ({ id: u.id, name: u.name, scopes: u.scopes, disabled: !!u.disabled, created: u.created });
export const slug = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '');

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });

// Wer ruft an? Admin oder aktiver Nutzer (mit Rechten). null = nicht angemeldet/gesperrt.
export async function whoami(req) {
  const secret = process.env.HQ_SECRET;
  if (!secret) return null;
  const uid = readSession(req, secret);
  if (!uid) return null;
  if (uid === ADMIN) return { uid, name: 'Fabian', scopes: null };
  const u = (await loadUsers()).find((x) => x.id === uid);
  return u && !u.disabled ? { uid, name: u.name, scopes: u.scopes } : null;
}

const state = () => getStore({ name: 'hq-state', consistency: 'strong' });
export const getState = async (key, fallback) => (await state().get(key, { type: 'json' })) ?? fallback;
export const setState = (key, value) => state().setJSON(key, value);
