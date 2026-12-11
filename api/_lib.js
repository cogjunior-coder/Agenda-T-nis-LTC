// Funções comuns do servidor (Vercel) para as notificações no celular.
// Variável de ambiente necessária no Vercel: SUPABASE_SECRET_KEY (chave sb_secret_… do Supabase).
const webpush = require('web-push');

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://fwgmktebmzrdtjfgcpqf.supabase.co').replace(/\/+$/, '');
const SITE = process.env.SITE_URL || 'https://agendatenis-ltc.vercel.app';

function key() {
  const k = process.env.SUPABASE_SECRET_KEY;
  if (!k) { const e = new Error('Falta a variável SUPABASE_SECRET_KEY no Vercel.'); e.status = 500; throw e; }
  return k;
}

async function rpc(fn, args) {
  const k = key();
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: k, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args || {})
  });
  const t = await r.text();
  if (!r.ok) { const e = new Error(`${fn}: ${r.status} ${t.slice(0, 300)}`); e.status = 502; throw e; }
  return t ? JSON.parse(t) : null;
}

// Confere se o token pertence a uma pessoa logada no site
async function validUser(token) {
  if (!token) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: key(), Authorization: `Bearer ${token}` } });
  if (!r.ok) return false;
  const u = await r.json().catch(() => null);
  return !!(u && u.id);
}

// Configuração guardada no Supabase (segredo do agendador e chaves VAPID, criadas na primeira vez)
async function config() {
  let c = (await rpc('notif_segredo')) || {};
  if (!c.vapid_public || !c.vapid_private) {
    const v = webpush.generateVAPIDKeys();
    await rpc('notif_guardar', { p_chave: 'vapid_public', p_valor: v.publicKey });
    await rpc('notif_guardar', { p_chave: 'vapid_private', p_valor: v.privateKey });
    c = (await rpc('notif_segredo')) || {};   // relê: se dois pedidos criaram ao mesmo tempo, vale o primeiro
  }
  return c;
}

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

module.exports = { webpush, rpc, validUser, config, json, SITE };
