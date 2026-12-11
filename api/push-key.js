// GET /api/push-key → chave pública que o celular usa para se inscrever
const { config, json } = require('./_lib');
module.exports = async (req, res) => {
  try { const c = await config(); json(res, 200, { publicKey: c.vapid_public }); }
  catch (e) { json(res, e.status || 500, { error: e.message }); }
};
