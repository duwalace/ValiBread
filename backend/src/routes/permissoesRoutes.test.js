import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const banco = vi.hoisted(() => {
  process.env.JWT_SECRET = 'segredo-permissoes-apenas-testes';
  return { from: vi.fn(), rpc: vi.fn(), buscarUsuario: vi.fn(), excluir: vi.fn(), dashboard: vi.fn() };
});

vi.mock('../config/supabase.js', () => ({ default: { from: banco.from, rpc: banco.rpc } }));
vi.mock('../models/usuarioModel.js', async importar => ({
  ...await importar(),
  buscarUsuarioPorId: banco.buscarUsuario,
}));
vi.mock('../middlewares/auditMiddleware.js', () => ({ registrarAuditoria: () => (_req, _res, next) => next() }));
vi.mock('../services/dashboardService.js', () => ({ obterDadosDashboard: banco.dashboard }));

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

  it('reserva administração de contas e supervisão ao Administrador; Operador fora da auditoria', async () => {
    for (const perfil of ['Operador', 'Gerente']) {
      conta(perfil);
      expect((await request(app).get('/api/auditoria/supervisao').set(auth)).status).toBe(403);
      expect((await request(app).put('/api/usuario/9').set(auth).send({ id_perfil: 1 })).status).toBe(403);
    }
    conta('Operador');
    expect((await request(app).get('/api/auditoria').set(auth)).status).toBe(403);
    conta('Gerente');
    expect((await request(app).get('/api/auditoria').set(auth).query({ modulo: 'Usuários' })).status).toBe(403);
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
    expect(resposta.body).toEqual([{
      ...evento, nome_usuario: 'Gerente de teste', id_leitor: null, id_uso_leitor: null,
      codigo_equipamento: null, operador_leitor: null, setor_leitor: null,
    }]);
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

describe('leitores, exclusão lógica e auditoria do gerente', () => {
  const consultaAuditoria = (eventos = []) => {
    const consulta = {
      select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(), ilike: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(), gt: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(),
      then: resolver => Promise.resolve({ data: eventos, error: null }).then(resolver),
    };
    banco.from.mockImplementation(tabela => tabela === 'auditoria_sistema'
      ? consulta
      : { select: () => ({ in: async () => ({ data: [{ id_leitor: 2, codigo_equipamento: 'ESP32-02', id_uso: 9, operador: 'Otto', setor: 'Expedição' }] }) }) });
    return consulta;
  };

  it('somente o Administrador cadastra leitores e gerencia credenciais e exclusões', async () => {
    const rotas = [
      () => request(app).post('/api/rfid/leitor').set(auth).send({ codigo_equipamento: 'ESP32-09', localizacao: 'Estoque' }),
      () => request(app).patch('/api/rfid/leitor/2/status').set(auth).send({ status: 'INATIVO' }),
      () => request(app).post('/api/rfid/leitor/2/credencial').set(auth),
      () => request(app).delete('/api/rfid/leitor/2/credencial').set(auth),
      () => request(app).patch('/api/rfid/leitor/2/exclusao').set(auth).send({ permite_exclusao: true }),
    ];
    for (const perfil of ['Operador', 'Gerente']) {
      conta(perfil);
      for (const rota of rotas) expect((await rota()).status).toBe(403);
    }
    conta('Administrador');
    expect((await request(app).post('/api/rfid/leitor').set(auth).send({ codigo_equipamento: 'esp 32', localizacao: 'X' })).status).toBe(400);
    expect((await request(app).patch('/api/rfid/leitor/2/exclusao').set(auth).send({ permite_exclusao: 'sim' })).status).toBe(400);
  });

  it('gera a credencial uma única vez e guarda só o SHA-256', async () => {
    conta('Administrador');
    const upsert = vi.fn(async () => ({ error: null }));
    banco.from.mockImplementation(tabela => tabela === 'leitor_rfid'
      ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id_leitor: 2, codigo_equipamento: 'ESP32-02', status: 'ATIVO' } }) }) }) }
      : { upsert });
    const resposta = await request(app).post('/api/rfid/leitor/2/credencial').set(auth);
    expect(resposta.status).toBe(201);
    expect(resposta.body.chave).toMatch(/^[0-9a-f]{64}$/);
    const gravado = upsert.mock.calls[0][0];
    expect(gravado.chave_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(gravado.chave_sha256).not.toBe(resposta.body.chave);
    expect(JSON.stringify(gravado)).not.toContain(resposta.body.chave);
  });

  it('a gestão consulta leitores com status administrativo e de conexão separados', async () => {
    conta('Gerente');
    const recente = new Date().toISOString();
    banco.from.mockImplementation(tabela => ({
      leitor_rfid: { select: () => ({ neq: (coluna, valor) => { expect([coluna, valor]).toEqual(['status', 'DESCARTADO']); return { order: async () => ({ data: [
        { id_leitor: 1, codigo_equipamento: 'ESP32-01', status: 'ATIVO', ultimo_sinal_em: recente },
        { id_leitor: 2, codigo_equipamento: 'ESP32-02', status: 'INATIVO', ultimo_sinal_em: recente },
      ] }) }; } }) },
      rfid_dispositivo_credencial: { select: async () => ({ data: [{ id_leitor: 1, chave_sha256: 'a'.repeat(64), permite_exclusao: true }] }) },
      rfid_uso_leitor: { select: () => ({ is: async () => ({ data: [{ id_uso: 4, id_leitor: 1, operador: 'Otto', setor: 'Expedição' }] }) }) },
    })[tabela]);
    const resposta = await request(app).get('/api/rfid/leitores/gestao').set(auth);
    expect(resposta.status).toBe(200);
    const [primeiro, segundo] = resposta.body.leitores;
    expect(primeiro).toMatchObject({ conexao: 'ONLINE', credencial_configurada: true, permite_exclusao: true, associacao: { id_uso: 4, operador: 'Otto' } });
    expect(segundo).toMatchObject({ status: 'INATIVO', conexao: 'OFFLINE', credencial_configurada: false, associacao: null });
    expect(JSON.stringify(resposta.body)).not.toContain('a'.repeat(64));
  });

  it('exclusão lógica para gestão com motivo; restauração só do Administrador', async () => {
    conta('Operador');
    expect((await request(app).patch('/api/pacote/42/excluir').set(auth).send({ motivo: 'Embalagem rasgada' })).status).toBe(403);
    conta('Gerente');
    expect((await request(app).patch('/api/pacote/42/excluir').set(auth).send({ motivo: 'curto' })).status).toBe(400);
    expect((await request(app).patch('/api/pacote/42/restaurar').set(auth).send({ motivo: 'Leitura errada' })).status).toBe(403);
    banco.rpc.mockResolvedValueOnce({ data: { sucesso: true, situacao: 'EXCLUIDO' }, error: null });
    expect((await request(app).patch('/api/pacote/42/excluir').set(auth).send({ motivo: 'Embalagem rasgada' })).status).toBe(200);
    expect(banco.rpc).toHaveBeenLastCalledWith('pacote_excluir_logico', expect.objectContaining({
      p_id_pacote: 42, p_usuario: 7, p_motivo: 'Embalagem rasgada',
      p_contexto: expect.objectContaining({ rota: '/api/pacote/42/excluir', metodo: 'PATCH' }),
    }));
    conta('Administrador');
    banco.rpc.mockResolvedValueOnce({ error: { code: '55000', message: 'Este pacote não está excluído.' } });
    expect((await request(app).patch('/api/pacote/42/restaurar').set(auth).send({ motivo: 'Leitura errada' })).status).toBe(409);
  });

  it('pacotes excluídos só aparecem para a gestão, quando pedidos', async () => {
    conta('Operador');
    expect((await request(app).get('/api/pacote').set(auth).query({ status: 'EXCLUIDO' })).status).toBe(403);
    expect((await request(app).get('/api/pacote').set(auth).query({ status: 'EXPEDIDO' })).status).toBe(400);
  });

  it('auditoria do gerente esconde Usuários e Segurança e aceita filtros de leitor, setor e recusa', async () => {
    conta('Gerente');
    const consulta = consultaAuditoria([{ id_auditoria: 5, id_usuario: null, id_leitor: 2, id_uso_leitor: 9, status_http: 403, detalhes: { motivo: 'SEM_PERMISSAO' } }]);
    const resposta = await request(app).get('/api/auditoria').set(auth).query({
      id_leitor: 2, setor: 'Exped_', resultado: 'recusada', ordem: 'asc', depoisDe: 3,
    });
    expect(resposta.status).toBe(200);
    expect(consulta.not).toHaveBeenCalledWith('modulo', 'in', '("Usuários","Segurança")');
    expect(consulta.eq).toHaveBeenCalledWith('id_leitor', 2);
    expect(consulta.ilike).toHaveBeenCalledWith('detalhes->>setor', '%Exped\\_%');
    expect(consulta.gte).toHaveBeenCalledWith('status_http', 401);
    expect(consulta.lt).toHaveBeenCalledWith('status_http', 500);
    expect(consulta.gt).toHaveBeenCalledWith('id_auditoria', 3);
    expect(consulta.order).toHaveBeenCalledWith('id_auditoria', { ascending: true });
    expect(resposta.body[0]).toMatchObject({ codigo_equipamento: 'ESP32-02', operador_leitor: 'Otto', setor_leitor: 'Expedição' });
    expect((await request(app).get('/api/auditoria').set(auth).query({ resultado: 'talvez' })).status).toBe(400);
  });

  it('os três perfis veem o dashboard global', async () => {
    expect((await request(app).get('/api/dashboard')).status).toBe(401);
    banco.dashboard.mockResolvedValue({ geradoEm: '2026-12-08T16:00:00.000Z' });
    for (const perfil of ['Operador', 'Gerente', 'Administrador']) {
      conta(perfil);
      const resposta = await request(app).get('/api/dashboard').set(auth);
      expect(resposta.status).toBe(200);
      expect(resposta.body.geradoEm).toBe('2026-12-08T16:00:00.000Z');
    }
    conta('Operador', false);
    expect((await request(app).get('/api/dashboard').set(auth)).status).toBe(401);
    conta('Visitante');
    expect((await request(app).get('/api/dashboard').set(auth)).status).toBe(403);
  });

  it('o Operador gera relatórios do dashboard, mas não lista Documentos nem o histórico de relatórios', async () => {
    conta('Visitante');
    expect((await request(app).get('/api/relatorio/preview').set(auth)).status).toBe(403);
    expect((await request(app).get('/api/export/inventario').set(auth)).status).toBe(403);
    conta('Operador');
    expect((await request(app).get('/api/relatorio/preview').set(auth)).status).not.toBe(403);
    expect((await request(app).get('/api/export/inventario').set(auth)).status).not.toBe(403);
    expect((await request(app).get('/api/chatbot/exports').set(auth)).status).toBe(403);
    expect((await request(app).get('/api/relatorio').set(auth)).status).toBe(403);
  });

  it('só o Administrador exclui leitores; o banco decide entre apagar e descartar', async () => {
    conta('Gerente');
    expect((await request(app).delete('/api/rfid/leitor/3').set(auth)).status).toBe(403);
    conta('Administrador');
    expect((await request(app).delete('/api/rfid/leitor/abc').set(auth)).status).toBe(400);
    banco.rpc.mockResolvedValueOnce({ data: { id_leitor: 3, codigo_equipamento: 'RFID-EST-001', resultado: 'EXCLUIDO' }, error: null });
    const resposta = await request(app).delete('/api/rfid/leitor/3').set(auth);
    expect(resposta.status).toBe(200);
    expect(resposta.body.resultado).toBe('EXCLUIDO');
    expect(banco.rpc).toHaveBeenLastCalledWith('leitor_rfid_excluir', expect.objectContaining({
      p_id_leitor: 3, p_usuario: 7, p_contexto: expect.objectContaining({ metodo: 'DELETE', rota: '/api/rfid/leitor/3' }),
    }));
    banco.rpc.mockResolvedValueOnce({ error: { code: '55000', message: 'Este leitor já foi descartado.' } });
    expect((await request(app).delete('/api/rfid/leitor/3').set(auth)).status).toBe(409);
  });
});
