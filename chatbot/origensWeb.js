const ORIGENS_LOCAIS = ['http://localhost:8080', 'http://127.0.0.1:8080'];

export const criarPoliticaOrigem = (env = process.env) => {
  const producao = env.NODE_ENV === 'production';
  const configuradas = (env.WEB_ALLOWED_ORIGINS ?? '').split(',').map(valor => valor.trim()).filter(Boolean);
  if (producao && configuradas.length === 0) {
    throw new Error('Configure WEB_ALLOWED_ORIGINS para iniciar em produção.');
  }

  const origens = new Set((configuradas.length ? configuradas : ORIGENS_LOCAIS).map(valor => {
    let url;
    try { url = new URL(valor); } catch { /* Validada abaixo. */ }
    if (!url || !['http:', 'https:'].includes(url.protocol) || (producao && url.protocol !== 'https:') ||
        (valor !== url.origin && valor !== url.origin + '/')) {
      throw new Error('WEB_ALLOWED_ORIGINS deve conter origens completas, sem caminhos ou curingas.');
    }
    return url.origin;
  }));
  const aceita = origem => origem === undefined || origens.has(origem);
  return {
    aceita,
    cors: { origin: (origem, responder) => responder(null, aceita(origem)) },
    allowRequest: (req, responder) => responder(null, aceita(req.headers.origin)),
  };
};
