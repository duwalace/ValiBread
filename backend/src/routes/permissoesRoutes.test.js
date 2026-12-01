import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const banco = vi.hoisted(() => {
  process.env.JWT_SECRET = 'segredo-permissoes-apenas-testes';
  return { from: vi.fn(), rpc: vi.fn(), buscarUsuario: vi.fn(), excluir: vi.fn() };
});

vi.mock('../config/supabase.js', () => ({ default: { from: banco.from, rpc: banco.rpc } }));
vi.mock('../models/usuarioModel.js', async importar => ({
  ...await importar(),
  buscarUsuarioPorId: banco.buscarUsuario,
}));
vi.mock('../middlewares/auditMiddleware.js', () => ({ registrarAuditoria: () => (_req, _res, next) => next() }));

import apiRoutes from './index.js';

const app = express();
app.use(express.json());
app.use('/api', apiRoutes);

// Todas as sessões de teste alegam ser Admin. A permissão real vem da conta atual no banco.
const token = jwt.sign({ id_usuario: 7, id_perfil: 1, nome_perfil: 'Administrador' }, process.env.JWT_SECRET, { expiresIn: '5m' });
const auth = { Authorization: 'Bearer ' + token };

const exclusoes = [
  { url: '/api/produto/42', status: 204 },
  { url: '/api/lote/42', status: 204 },
  { url: '/api/pacote/42', status: 204 },
  { url: '/api/rfid/etiqueta', status: 200, corpo: { epc: 'D3A00142' } },
  { url: '/api/alerta/42/visto', status: 200 },
];
const requisitarExclusao = ({ url, corpo }) => request(app).delete(url).set(auth).send(corpo);
const conta = (nome, ativo = true) => banco.buscarUsuario.mockResolvedValue({ ativo, perfil: { nome } });

beforeEach(() => {
  vi.resetAllMocks();
  banco.excluir.mockReturnValue({ eq: vi.fn(async () => ({ error: null })) });
  banco.from.mockImplementation(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(async () => ({ count: 0, error: null })),
      order: vi.fn(() => ({
        limit: vi.fn(async () => ({ data: [], error: null })),
      })),
    })),
    delete: banco.excluir,
  }));
  banco.rpc.mockResolvedValue({ data: {}, error: null });
});

describe('limites entre Operador, Gerente e Administrador', () => {
  it.each(exclusoes)('só o Administrador pode excluir em $url', async caso => {
    expect((await request(app).delete(caso.url)).status).toBe(401);
    for (const perfil of ['Operador', 'Gerente']) {
      conta(perfil);
      expect((await requisitarExclusao(caso)).status).toBe(403);
    }
    conta('Administrador', false);
    expect((await requisitarExclusao(caso)).status).toBe(401);
    expect(banco.from).not.toHaveBeenCalled();
    expect(banco.rpc).not.toHaveBeenCalled();

    conta('Administrador');
    expect((await requisitarExclusao(caso)).status).toBe(caso.status);
  });

  it('mantém a correção de status no perfil de gestão e o recebimento RFID no Operador', async () => {
    conta('Operador');
    expect((await request(app).patch('/api/pacote/42/status').set(auth).send({ status: 'EM_ESTOQUE' })).status).toBe(403);
    const recebimento = await request(app).post('/api/rfid/cadastrar').set(auth).send({
      epc: 'D3A00142', id_produto: 1, id_local: 2, quantidade: 3, data_validade: '2027-02-01',
    });
    expect(recebimento.status).toBe(201);
    expect(banco.rpc).toHaveBeenCalledWith('rfid_cadastrar_com_validade', expect.objectContaining({ p_usuario: 7 }));

    conta('Gerente');
    banco.from.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { id_pacote: 42, status: 'EM_ESTOQUE' }, error: null }),
        }),
      }),
    });
    expect((await request(app).patch('/api/pacote/42/status').set(auth).send({ status: 'EM_ESTOQUE' })).status).toBe(400);
    expect((await request(app).patch('/api/pacote/42/status').set(auth).send({
      status: 'EM_ESTOQUE', justificativa: 'Expedição cancelada.',
    })).status).toBe(200);
    expect(banco.rpc).toHaveBeenLastCalledWith('pacote_retornar_estoque_com_auditoria', {
      p_id_pacote: 42,
      p_id_usuario: 7,
      p_justificativa: 'Expedição cancelada.',
    });
  });

  it('reserva administração de contas e auditoria ao Administrador', async () => {
    for (const perfil of ['Operador', 'Gerente']) {
      conta(perfil);
      expect((await request(app).get('/api/auditoria').set(auth)).status).toBe(403);
      expect((await request(app).get('/api/auditoria/supervisao').set(auth)).status).toBe(403);
      expect((await request(app).put('/api/usuario/9').set(auth).send({ id_perfil: 1 })).status).toBe(403);
    }
    conta('Administrador');
    expect((await request(app).get('/api/auditoria').set(auth)).status).toBe(200);
    expect((await request(app).get('/api/auditoria/supervisao')).status).toBe(401);
    expect((await request(app).get('/api/auditoria/supervisao?dias=8').set(auth)).status).toBe(400);
  });

  it('filtra a auditoria por gerente e responsável, resolve o nome e preserva o cursor', async () => {
    conta('Administrador');
    const evento = {
      id_auditoria: 88, id_usuario: 12, perfil_usuario: 'Gerente', acao: 'Retorno ao estoque',
      detalhes: { justificativa: 'Expedição cancelada.' },
    };
    const consulta = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      ilike: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      then: resolver => Promise.resolve({ data: [evento], error: null }).then(resolver),
    };
    const buscarNomes = vi.fn(async () => ({ data: [{ id_usuario: 12, nome: 'Gerente de teste' }] }));
    banco.from.mockImplementation(tabela => tabela === 'auditoria_sistema'
      ? consulta
      : { select: () => ({ in: buscarNomes }) });

    const resposta = await request(app).get('/api/auditoria').set(auth).query({
      perfil: 'Gerente', id_usuario: 12, antesDe: 90, acao: 'retorno', dataInicio: '2026-12-01', dataFim: '2026-12-01',
    });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual([{ ...evento, nome_usuario: 'Gerente de teste' }]);
    expect(consulta.eq).toHaveBeenCalledWith('perfil_usuario', 'Gerente');
    expect(consulta.eq).toHaveBeenCalledWith('id_usuario', 12);
    expect(consulta.ilike).toHaveBeenCalledWith('acao', '%retorno%');
    expect(consulta.lt).toHaveBeenCalledWith('id_auditoria', 90);
    expect(consulta.gte).toHaveBeenCalledWith('data_hora', '2026-12-01T03:00:00.000Z');
    expect(consulta.lt).toHaveBeenCalledWith('data_hora', '2026-12-02T03:00:00.000Z');
    expect(buscarNomes).toHaveBeenCalledWith('id_usuario', [12]);
  });

  it('mantém o pacote intacto se a função transacional ainda não estiver disponível', async () => {
    conta('Gerente');
    banco.rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } });
    const resposta = await request(app).patch('/api/pacote/42/status').set(auth).send({
      status: 'EM_ESTOQUE', justificativa: 'Expedição cancelada.',
    });
    expect(resposta.status).toBe(503);
    expect(banco.rpc).toHaveBeenCalledOnce();
    expect(banco.from).not.toHaveBeenCalled();
  });
});
