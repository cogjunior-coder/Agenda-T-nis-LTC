// GET /api/hora → hora oficial do servidor. O site usa para seguir o horário certo
// (fuso de Porto Alegre), mesmo que o relógio do celular esteja errado.
module.exports = (req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ agora: Date.now() }));
};
