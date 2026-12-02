import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../config/supabase.js', () => ({ default: { from } }));
vi.mock('../models/usuarioModel.js', () => ({
  buscarUsuarioPorId: async () => ({ ativo: true, perfil: { nome: 'Operador' } }),
}));
vi.mock('../middlewares/authMiddleware.js', () => ({
  autenticar(req, _res, next) { req.usuario = { id_usuario: 3 }; next(); },
}));
vi.mock('../middlewares/auditMiddleware.js', () => ({ registrarAuditoria: () => (_req, _res, next) => next() }));

import localRoutes from './localRoutes.js';

const app = express();
app.use('/api/locais', localRoutes);

const consulta = (dados) => {
  const cadeia = {};
  for (const metodo of ['select', 'eq', 'order', 'in']) cadeia[metodo] = vi.fn(() => cadeia);
  cadeia.limit = vi.fn(async () => ({ data: dados, error: null }));
  cadeia.then = (resolver) => resolver({ data: dados, error: null });
  return cadeia;
};

describe('meus cadastros recentes', () => {
  it('mostra a situação atual de cada pacote cadastrado', async () => {
    const eventos = [
      { id_evento: 2, id_pacote: 11, epc: '13DDC12F', produto: 'Biscoito', data_validade: '2027-03-02' },
      { id_evento: 1, id_pacote: 10, epc: 'B3591A14', produto: 'Pão de queijo', data_validade: '2027-03-30' },
    ];
    from.mockImplementation((tabela) => (tabela === 'historico_cadastro_rfid'
      ? consulta(eventos)
      : consulta([{ id_pacote: 10, status: 'EXCLUIDO' }, { id_pacote: 11, status: 'EM_ESTOQUE' }])));

    const resposta = await request(app).get('/api/locais/historico/meus-cadastros');
    expect(resposta.status).toBe(200);
    expect(resposta.body.map((evento) => [evento.epc, evento.situacao_pacote]))
      .toEqual([['13DDC12F', 'EM_ESTOQUE'], ['B3591A14', 'EXCLUIDO']]);
  });
});
