// Schützt /hq mit einem Passwort. Läuft serverseitig bei Netlify (Edge Function),
// das Passwort steht NUR in den Netlify-Umgebungsvariablen, nie im Repository.
//   HQ_PASSWORD  – das Passwort für den Login
//   HQ_SECRET    – langer Zufallswert zum Signieren des Login-Cookies
// Fehlt eins davon, bleibt das HQ zu (503).

declare const Netlify: { env: { get(name: string): string | undefined } };

const COOKIE = 'hq_session';
const DAYS = 30;
const enc = new TextEncoder();

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function same(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function readCookie(req: Request): string | null {
  const raw = req.headers.get('cookie') ?? '';
  const hit = raw.split(';').map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='));
  return hit ? decodeURIComponent(hit.slice(COOKIE.length + 1)) : null;
}

// Cookie-Format: <ablauf>.<uid>.<signatur>  (uid = "admin" oder Nutzer-ID)
async function session(req: Request, secret: string): Promise<string | null> {
  const [exp, uid, sig] = (readCookie(req) ?? '').split('.');
  if (!exp || !uid || !sig || Number(exp) < Date.now()) return null;
  return same(sig, await hmac(secret, `hq:${exp}:${uid}`)) ? uid : null;
}
async function cookieFor(uid: string, secret: string): Promise<string> {
  const exp = String(Date.now() + DAYS * 86400000);
  const token = `${exp}.${uid}.${await hmac(secret, `hq:${exp}:${uid}`)}`;
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/hq; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
}

// Fragt die Function nach dem Nutzer (aktiv? welche Bereiche?). 60 Sekunden gemerkt, damit Sperren schnell greifen.
type Info = { scopes: string[]; name: string } | null;
const memo = new Map<string, { at: number; info: Info }>();
async function internal(origin: string, secret: string, body: object): Promise<Response> {
  return fetch(origin + '/.netlify/functions/hq-internal', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hq-secret': secret },
    body: JSON.stringify(body),
  });
}
async function userInfo(origin: string, secret: string, uid: string): Promise<Info> {
  const hit = memo.get(uid);
  if (hit && Date.now() - hit.at < 60_000) return hit.info;
  let info: Info = null;
  try {
    const r = await internal(origin, secret, { action: 'check', uid });
    info = r.ok ? await r.json() : null;
  } catch { info = null; }
  memo.set(uid, { at: Date.now(), info });
  return info;
}

// Schneidet data.json auf die Bereiche zu, die ein Nutzer sehen darf.
// deno-lint-ignore no-explicit-any
function filterData(d: any, scopes: string[], name: string) {
  const S = new Set(scopes);
  // deno-lint-ignore no-explicit-any
  const projects = d.projects.map((p: any) => {
    if (S.has(p.id)) return p;
    // deno-lint-ignore no-explicit-any
    const teams = (p.teams ?? []).filter((t: any) => S.has(`${p.id}:${t.id}`));
    return teams.length ? { ...p, teams } : null;
  }).filter(Boolean);
  // deno-lint-ignore no-explicit-any
  const ids = new Set(projects.map((p: any) => p.id));
  return {
    ...d,
    anrede: name,
    summary: projects.length ? 'Hier siehst du die Bereiche, die für dich freigegeben sind.' : 'Für dich ist noch nichts freigegeben.',
    kpis: [],
    projects,
    // deno-lint-ignore no-explicit-any
    todos: d.todos.filter((t: any) => ids.has(t.project)),
  };
}

const head = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
};

function loginPage(error = false): Response {
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>HQ · Login</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f6f2;color:#0a0a0a;font:500 16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:16px}
form{width:100%;max-width:360px;background:#fff;border:1px solid #e5e2da;border-radius:20px;padding:28px;display:grid;gap:14px}
img{width:150px;height:auto}h1{margin:4px 0 0;font-size:28px;letter-spacing:-.02em}p{margin:0;color:#555}
input{width:100%;font:inherit;padding:12px 14px;border:1.5px solid #cfcac0;border-radius:12px}input:focus{outline:2px solid #0a0a0a;outline-offset:1px}
button{font:inherit;font-weight:700;padding:12px;border:0;border-radius:12px;background:#0a0a0a;color:#fff;cursor:pointer}
.err{color:#b3261e;font-weight:600}
</style></head><body>
<form method="post" action="/hq/login">
<img src="/assets/img/logo_ink.png" alt="Two Different Socks">
<h1>HQ</h1><p>Anmelden</p>
${error ? '<p class="err">Name oder Passwort stimmt nicht.</p>' : ''}
<input type="text" name="name" placeholder="Name (leer lassen = Chef)" autocomplete="username" autocapitalize="none">
<input type="password" name="password" placeholder="Passwort" autocomplete="current-password" required autofocus>
<button type="submit">Anmelden</button>
</form></body></html>`;
  return new Response(html, { status: 401, headers: head });
}

export default async (req: Request, context: { next: () => Promise<Response> }) => {
  const url = new URL(req.url);
  const password = Netlify.env.get('HQ_PASSWORD');
  const secret = Netlify.env.get('HQ_SECRET');
  if (!password || !secret) {
    return new Response('HQ ist noch nicht eingerichtet (HQ_PASSWORD / HQ_SECRET fehlen).', { status: 503, headers: head });
  }

  if (url.pathname === '/hq/logout') {
    return new Response(null, {
      status: 303,
      headers: { location: '/hq/', 'set-cookie': `${COOKIE}=; Path=/hq; Max-Age=0; HttpOnly; Secure; SameSite=Strict` },
    });
  }

  if (url.pathname === '/hq/login' && req.method === 'POST') {
    const form = await req.formData();
    const name = String(form.get('name') ?? '').trim();
    const given = String(form.get('password') ?? '');
    let uid: string | null = null;
    if (!name || name.toLowerCase() === 'admin' || name.toLowerCase() === 'chef') {
      if (same(given, password)) uid = 'admin';
    } else {
      try {
        const r = await internal(url.origin, secret, { action: 'login', name, password: given });
        if (r.ok) uid = (await r.json()).uid;
      } catch { /* Function nicht erreichbar: Login scheitert */ }
    }
    if (!uid) {
      await new Promise((r) => setTimeout(r, 800)); // bremst Rateversuche
      return loginPage(true);
    }
    return new Response(null, { status: 303, headers: { location: '/hq/', 'set-cookie': await cookieFor(uid, secret) } });
  }

  const uid = await session(req, secret);
  if (!uid) return loginPage();

  // Admin: alles, data.json bekommt nur Rolle und Name dazu
  const isAdmin = uid === 'admin';
  let info: Info = null;
  if (!isAdmin) {
    info = await userInfo(url.origin, secret, uid);
    if (!info) {
      const res = loginPage(); // gesperrt oder gelöscht
      res.headers.set('set-cookie', `${COOKIE}=; Path=/hq; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
      return res;
    }
    if (url.pathname.startsWith('/hq/zugriff') || url.pathname.startsWith('/hq/api/users')) {
      return new Response('Kein Zugriff', { status: 403, headers: head });
    }
    if (url.pathname === '/hq/api/awin' && !info.scopes.some((s) => s === 'mwi' || s.startsWith('mwi:'))) {
      return new Response('Kein Zugriff', { status: 403, headers: head });
    }
  }

  if (url.pathname === '/hq/api/vinwear' && !isAdmin) {
    const mine = info!.scopes.filter((x) => x === 'vin' || x.startsWith('vin:'));
    if (!mine.length) return new Response('Kein Zugriff', { status: 403, headers: head });
    const res = await context.next();
    if (!res.ok || mine.includes('vin')) return res;
    const d = await res.json();
    const allowed = new Set(mine.map((x) => x.slice(4)));
    d.teams = Object.fromEntries(Object.entries(d.teams ?? {}).filter(([k]) => allowed.has(k)));
    return new Response(JSON.stringify(d), { status: 200, headers: head_json });
  }

  if (url.pathname === '/hq/data.json') {
    const res = await context.next();
    const d = await res.json();
    const out = isAdmin ? { ...d, role: 'admin' } : { ...filterData(d, info!.scopes, info!.name), role: 'user' };
    return new Response(JSON.stringify(out), { status: 200, headers: head_json });
  }
  return; // angemeldet: Seite normal ausliefern
};

const head_json = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };

export const config = { path: ['/hq', '/hq/*'] };
