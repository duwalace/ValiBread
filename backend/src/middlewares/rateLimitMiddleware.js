import { rateLimit } from 'express-rate-limit';

export const limitarRequisicoes = (quantidade, janelaMs, mensagem) => rateLimit({
  windowMs: janelaMs,
  limit: quantidade,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { erro: mensagem },
});

// Compartilhado pelas rotas do hardware. A margem inclui o tráfego normal dos dois leitores e heartbeats.
export const limitarDispositivoRfid = limitarRequisicoes(300, 60_000, 'Limite temporário de requisições RFID atingido.');
