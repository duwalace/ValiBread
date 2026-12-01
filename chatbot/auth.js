export const obterJwtSecret = (secret = process.env.JWT_SECRET) => {
  if (typeof secret !== 'string' || secret.trim().length === 0) {
    throw new Error(
      '[chatbot] JWT_SECRET não definida. Configure a variável em backend/.env antes de iniciar o chatbot.'
    );
  }

  if (process.env.NODE_ENV === 'production' && Buffer.byteLength(secret.trim()) < 32) {
    throw new Error('[chatbot] Use uma JWT_SECRET de pelo menos 32 bytes em produção.');
  }
  return secret;
};
