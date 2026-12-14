/**
 * Тамыр · вход через Telegram.
 *
 * Cloudflare Worker (бесплатный план). Принимает данные, которые Telegram Login вернул сайту,
 * проверяет подпись Telegram ключом бота и выдаёт Firebase custom token. Сайт входит с ним
 * через signInWithCustomToken. Токен бота и ключ сервисного аккаунта живут только здесь,
 * в секретах воркера, и никогда не попадают на сайт или в репозиторий.
 *
 * Секреты воркера (Settings → Variables and Secrets, тип Secret):
 *   BOT_TOKEN       — токен бота от @BotFather
 *   FB_CLIENT_EMAIL — client_email из JSON-ключа сервисного аккаунта Firebase
 *   FB_PRIVATE_KEY  — private_key из того же JSON (целиком, с BEGIN/END)
 *   ALLOWED_ORIGIN  — адрес сайта без слеша в конце, например https://hackathon-kz.github.io
 *                     (можно несколько через запятую)
 *
 * Проверка подписи — по документации Telegram: https://core.telegram.org/widgets/login#checking-authorization
 */

const MAX_AGE_SEC = 24 * 60 * 60; // данные входа старше суток не принимаем
const enc = new TextEncoder();

export default {
  async fetch(req, env) {
    const origins = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': origins.includes(origin) ? origin : (origins[0] || 'null'),
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    const json = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!origins.includes(origin)) return json({ error: 'origin' }, 403);
    if (!env.BOT_TOKEN || !env.FB_CLIENT_EMAIL || !env.FB_PRIVATE_KEY) return json({ error: 'setup' }, 500);

    let data;
    try { data = await req.json(); } catch { return json({ error: 'body' }, 400); }
    if (!data || typeof data.hash !== 'string' || !data.id || !data.auth_date) return json({ error: 'body' }, 400);

    // 1. Проверяем подпись: HMAC-SHA256(data_check_string, SHA256(bot_token)) == hash
    const checkString = Object.keys(data).filter(k => k !== 'hash' && data[k] !== undefined && data[k] !== null)
      .sort().map(k => `${k}=${data[k]}`).join('\n');
    const secret = await crypto.subtle.digest('SHA-256', enc.encode(env.BOT_TOKEN));
    const hmacKey = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = hex(await crypto.subtle.sign('HMAC', hmacKey, enc.encode(checkString)));
    if (!safeEqual(sig, data.hash.toLowerCase())) return json({ error: 'signature' }, 401);

    // 2. Данные свежие
    const age = Math.floor(Date.now() / 1000) - Number(data.auth_date);
    if (!(age >= -60 && age <= MAX_AGE_SEC)) return json({ error: 'expired' }, 401);

    // 3. Выпускаем Firebase custom token. uid = 'tg:<id>'. В токен не кладём ничего, кроме uid.
    const uid = 'tg:' + String(data.id).replace(/\D/g, '');
    const token = await firebaseCustomToken(uid, env.FB_CLIENT_EMAIL, env.FB_PRIVATE_KEY);
    const name = [data.first_name, data.last_name].filter(Boolean).join(' ').slice(0, 40) || (data.username ? '@' + data.username : 'Telegram');
    return json({ token, name });
  },
};

/** Custom token по документации Firebase: JWT RS256, подписанный ключом сервисного аккаунта. */
async function firebaseCustomToken(uid, clientEmail, privateKeyPem) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: clientEmail,
    sub: clientEmail,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    uid,
  };
  const unsigned = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(payload));
  const pem = privateKeyPem.replace(/\\n/g, '\n').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned));
  return unsigned + '.' + b64url(new Uint8Array(signature));
}

function b64url(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : input;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); }
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
