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
const envio = { codigo_fita: '04a1f00b', produto_id: 1, quantidade: 12, setor: 'Estoque', lote: '07' };
const equipamento = 'a'.repeat(64);
const chaveOutroLeitor = 'b'.repeat(64);
const credencial = (chave, id = 3) => ({
  id_leitor: id, id_responsavel: 9,
  chave_sha256: createHash('sha256').update(chave).digest('hex'),
  leitor_rfid: { status: 'ATIVO' },
  usuario: { ativo: true, perfil: { nome: 'Operador' } },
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
  it('recebe o JSON do ESP32 com a chave do hardware e preserva o lote textual', async () => {
    rpc.mockResolvedValue({ data: id, error: null });
    expect((await receber().send(envio)).status).toBe(401);
    const recebido = await enviar().send(envio);
    expect(recebido.status).toBe(202);
    expect(recebido.body.id).toBe(id);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('rfid_receber_cadastro_privado', {
      p_epc: '04A1F00B', p_produto: 1, p_quantidade: 12, p_setor: 'Estoque', p_lote: '07',
      p_leitor: 3, p_responsavel: 9,
    });
    expect(to).toHaveBeenCalledExactlyOnceWith('rfid:usuario:9');
    expect(emit).toHaveBeenCalledWith('rfid:fila-atualizada', undefined);
  });

  it('rejeita quantidade zero e lote numérico antes da gravação', async () => {
    expect((await enviar().send({ ...envio, quantidade: 0 })).status).toBe(400);
    expect((await enviar().send({ ...envio, lote: 7 })).status).toBe(400);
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
    { usuario: { ativo: false } },
  ])('recusa um leitor ou responsável indisponível (%j)', async (indisponivel) => {
    from.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...credencial(equipamento), ...indisponivel } }) }) }),
    });
    expect((await enviar().send(envio)).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('filtra a fila pelo usuário autenticado e não descarta o envio de outro usuário', async () => {
    const consulta = {
      select: vi.fn().mockReturnThis(), delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    from.mockReturnValue(consulta);
    const lista = await request(app).get('/api/rfid/cadastros-leitor').set('Authorization', 'Bearer outro');
    expect(lista.body).toEqual([]);
    expect(consulta.eq).toHaveBeenCalledWith('id_responsavel', 10);
    consulta.eq.mockClear();
    const descarte = await request(app).delete(`/api/rfid/cadastros-leitor/${id}`).set('Authorization', 'Bearer outro');
    expect(descarte.status).toBe(404);
    expect(consulta.eq.mock.calls).toEqual([['id', id], ['id_responsavel', 10]]);
  });
});
