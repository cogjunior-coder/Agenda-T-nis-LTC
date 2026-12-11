// POST /api/tick — envia as notificações da fila.
// Chamado a cada minuto pelo agendador do Supabase (cabeçalho x-cron-secret)
// e pelo site logo depois de cada ação (com o login da pessoa).
const { webpush, rpc, validUser, config, json, SITE } = require('./_lib');

async function emLotes(lista, n, fn) {
  for (let i = 0; i < lista.length; i += n) await Promise.all(lista.slice(i, i + n).map(fn));
}

module.exports = async (req, res) => {
  if (req.method !== 'POST' && req.method !== 'GET') return json(res, 405, { error: 'Use POST.' });
  try {
    const c = await config();
    const segredo = req.headers['x-cron-secret'];
    let ok = !!segredo && segredo === c.cron_secret;
    if (!ok) {
      const a = req.headers.authorization || '';
      ok = a.startsWith('Bearer ') && await validUser(a.slice(7));
    }
    if (!ok) return json(res, 401, { error: 'Não autorizado.' });

    await rpc('aplicar_penalidades');   // penalidades no horário certo (geram a notificação de bloqueio)
    await rpc('gerar_lembretes');       // lembretes de check-in

    webpush.setVapidDetails(SITE, c.vapid_public, c.vapid_private);
    const itens = (await rpc('push_reivindicar', { p_lim: 200 })) || [];
    const okIds = [], erroIds = [], mortos = [];

    await emLotes(itens, 10, async it => {
      const payload = JSON.stringify({ title: it.titulo, body: it.corpo, url: it.url || '/', tag: it.chave || String(it.id) });
      let entregue = 0, falhou = 0;
      for (const ap of (it.aparelhos || [])) {
        try {
          await webpush.sendNotification({ endpoint: ap.endpoint, keys: { p256dh: ap.p256dh, auth: ap.auth } },
            payload, { TTL: 6 * 3600, urgency: 'high' });
          entregue++;
        } catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) mortos.push(ap.id);   // aparelho desinstalou ou trocou
          else falhou++;
        }
      }
      if (entregue || !falhou) okIds.push(it.id); else erroIds.push(it.id);
    });

    if (itens.length) await rpc('push_concluir', { p_ok: okIds, p_erro: erroIds, p_aparelhos_mortos: mortos });
    json(res, 200, { processadas: itens.length, enviadas: okIds.length, erros: erroIds.length, aparelhos_removidos: mortos.length });
  } catch (e) {
    json(res, e.status || 500, { error: e.message });
  }
};
