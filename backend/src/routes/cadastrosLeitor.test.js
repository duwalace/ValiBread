import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

const { rpc, from, to, emit } = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), to: vi.fn(), emit: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({ default: { rpc, from } }));
vi.mock('../server.js', () => ({ io: { to } }));
vi.mock('../models/usuarioModel.js', () => ({ buscarUsuarioPorId: vi.fn() }));
vi.mock('../middlewares/authMiddleware.js', () => ({
  autenticar(req, res, next) {
    if (!req.get('Authorization')) return res.sendStatus(401);
    req.usuario = { id_usuario: req.get('Authorization') === 'Bearer outro' ? 10 : 9, nome_perfil: 'Operador' };
    next();
  },
}));
vi.mock('../middlewares/auditMiddleware.js', () => ({ registrarAuditoria: () => (_req, _res, next) => next() }));

import rfidRoutes from './rfidRoutes.js';
import { buscarUsuarioPorId } from '../models/usuarioModel.js';

const app = express();
app.use(express.json());
app.use('/api/rfid', rfidRoutes);

const id = '59230cd4-2dd7-4770-9fa4-d643329f5855';
const envio = { codigo_fita: '04a1f00b', produto_id: 1, quantidade: 12, setor: 'Estoque', id_local: 5 };
const equipamento = 'a'.repeat(64);
const chaveOutroLeitor = 'b'.repeat(64);
const credencial = (chave, id = 3) => ({
  id_leitor: id,
  chave_sha256: createHash('sha256').update(chave).digest('hex'),
  leitor_rfid: { status: 'ATIVO' },
});
const receber = () => request(app).post('/api/rfid/dispositivo/cadastrar');
const enviar = (idLeitor = '3', chave = equipamento) => receber().set('X-Reader-Id', idLeitor).set('X-Api-Key', chave);
const confirmar = () => request(app).post(`/api/rfid/cadastros-leitor/${id}/confirmar`);
const cadastro = { id_local: 5, data_validade: '2027-01-31' };

beforeEach(() => {
  vi.resetAllMocks();
  buscarUsuarioPorId.mockResolvedValue({ ativo: true, perfil: { nome: 'Operador' } });
  to.mockReturnValue({ emit });
  from.mockImplementation((tabela) => {
    if (tabela !== 'rfid_dispositivo_credencial') throw new Error('Tabela inesperada');
    return { select: () => ({
      eq: (_coluna, idLeitor) => ({
        maybeSingle: async () => ({ data: idLeitor === 3 ? credencial(equipamento) : credencial(chaveOutroLeitor, 4) }),
      }),
    }) };
  });
});

describe('Cadastros do leitor de mão', () => {
  it('recebe o lote escolhido e identifica o leitor pela credencial, sem conta vinculada', async () => {
    rpc.mockResolvedValue({ data: id, error: null });
    expect((await receber().send(envio)).status).toBe(401);
    const recebido = await enviar().send(envio);
    expect(recebido.status).toBe(202);
    expect(recebido.body.id).toBe(id);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('rfid_receber_cadastro_local', {
      p_epc: '04A1F00B', p_produto: 1, p_quantidade: 12, p_local: 5, p_leitor: 3,
    });
    expect(to).toHaveBeenCalledExactlyOnceWith('rfid:painel');
    expect(emit).toHaveBeenCalledWith('rfid:fila-atualizada', { id_leitor: 3 });
  });

  it.each([
    ['TAG_JA_CADASTRADA', 'Esta etiqueta já está cadastrada. Use o modo Leitura para ver o pacote.'],
    ['TAG_EM_ESPERA', 'Esta etiqueta já está na fila de outro leitor. Confirme ou descarte o envio no painel.'],
    ['SEM_ASSOCIACAO', 'O leitor não está associado a um funcionário.'],
  ])('devolve ao LCD o motivo exato da recusa do cadastro: %s', async (codigo, erro) => {
    rpc.mockResolvedValueOnce({ error: { code: codigo === 'SEM_ASSOCIACAO' ? '42501' : '23505', message: erro, hint: codigo } });
    const resposta = await enviar().send(envio);
    expect(resposta.status).toBe(codigo === 'SEM_ASSOCIACAO' ? 403 : 409);
    expect(resposta.body).toEqual({ erro, codigo });
  });

  it('rejeita quantidade zero, lote digitado e ID inválido antes da gravação', async () => {
    expect((await enviar().send({ ...envio, quantidade: 0 })).status).toBe(400);
    expect((await enviar().send({ ...envio, id_local: undefined, lote: '07' })).status).toBe(400);
    expect((await enviar().send({ ...envio, id_local: -1 })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('exige sessão Web e confirma com data de fabricação usando o operador autenticado', async () => {
    expect((await request(app).get('/api/rfid/cadastros-leitor')).status).toBe(401);
    expect((await confirmar().set('X-Api-Key', equipamento).send(cadastro)).status).toBe(401);
    expect((await confirmar().set('Authorization', 'Bearer teste').send({ ...cadastro, data_validade: '2027-02-30' })).status).toBe(400);
    rpc.mockResolvedValue({ data: { pacote: { id_pacote: 10, lote_fabricacao: '07' } }, error: null });
    const resultado = await confirmar().set('Authorization', 'Bearer teste').send({
      id_local: 5, data_fabricacao: '2026-11-28', id_usuario: 99, id_produto: 99,
    });
    expect(resultado.status).toBe(201);
    expect(resultado.body.pacote.lote_fabricacao).toBe('07');
    expect(rpc).toHaveBeenCalledExactlyOnceWith('rfid_confirmar_cadastro_privado', {
      p_envio: id, p_usuario: 9, p_local: 5, p_fabricacao: '2026-11-28', p_validade: null,
    });
  });

  it('recusa credencial de outro leitor, ID divergente no corpo e chave compartilhada antiga', async () => {
    expect((await enviar('4').send(envio)).status).toBe(401);
    expect((await enviar().send({ ...envio, id_leitor: 4 })).status).toBe(401);
    expect((await enviar('3', 'chave-antiga').send(envio)).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it.each([
    { chave_sha256: null },
    { leitor_rfid: { status: 'INATIVO' } },
  ])('recusa um leitor indisponível (%j)', async (indisponivel) => {
    from.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...credencial(equipamento), ...indisponivel } }) }) }),
    });
    expect((await enviar().send(envio)).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('compartilha a fila entre sessões autorizadas e reserva ações para envios identificados', async () => {
    const fila = [{ id, id_leitor: 3, id_local: 5 }];
    const consulta = {
      select: vi.fn().mockReturnThis(), delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: fila, error: null }),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    from.mockReturnValue(consulta);
    for (const token of ['Bearer teste', 'Bearer outro']) {
      const lista = await request(app).get('/api/rfid/cadastros-leitor').set('Authorization', token);
      expect(lista.body).toEqual(fila);
    }
    expect(consulta.not).toHaveBeenCalledWith('id_leitor', 'is', null);
    expect(consulta.eq).not.toHaveBeenCalled();
    const descarte = await request(app).delete(`/api/rfid/cadastros-leitor/${id}`).set('Authorization', 'Bearer outro');
    expect(descarte.status).toBe(404);
    expect(consulta.eq).toHaveBeenCalledExactlyOnceWith('id', id);
    expect(consulta.not).toHaveBeenLastCalledWith('id_leitor', 'is', null);
  });

  it('lista até 20 lotes ativos por página para o leitor autenticado', async () => {
    const locais = Array.from({ length: 21 }, (_, indice) => ({ id_local: indice + 21, codigo: `P${indice + 21}` }));
    const consulta = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: locais, error: null }),
    };
    const credenciais = from.getMockImplementation();
    from.mockImplementation(tabela => tabela === 'local_armazenamento' ? consulta : credenciais(tabela));
    const rota = '/api/rfid/dispositivo/locais';
    const pedir = (pagina) => request(app).get(rota).query({ pagina }).set('X-Reader-Id', '3').set('X-Api-Key', equipamento);
    expect((await request(app).get(rota)).status).toBe(401);
    expect((await pedir(-1)).status).toBe(400);
    const resposta = await pedir(1);
    expect(resposta.body).toEqual({ locais: locais.slice(0, 20), tem_mais: true });
    expect(consulta.eq).toHaveBeenCalledWith('ativo', true);
    expect(consulta.order).toHaveBeenCalledWith('id_local');
    expect(consulta.range).toHaveBeenCalledExactlyOnceWith(20, 40);
  });
});
