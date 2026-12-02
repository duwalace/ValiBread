import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  from: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  default: { from: mocks.from },
}));

import { registrarAuditoria } from './auditMiddleware.js';

const criarResposta = (statusCode = 200) => {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  res.locals = {};
  res.get = vi.fn(() => 'Vitest');
  return res;
};

describe('registrarAuditoria', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ insert: mocks.insert });
    mocks.insert.mockResolvedValue({ error: null });
  });

  it('registra uma operação autenticada após resposta bem-sucedida, sem gravar o corpo', async () => {
    const req = {
      usuario: { id_usuario: 17, nome_perfil: 'Gerente' },
      method: 'PATCH',
      originalUrl: '/api/produto/9?interno=1',
      params: { id: '9' },
      body: { senha: 'nao-deve-ser-gravada', nome: 'Produto' },
      ip: '127.0.0.1',
      get: () => 'Vitest',
    };
    const res = criarResposta(200);
    const next = vi.fn();

    registrarAuditoria({
      modulo: 'Estoque',
      acao: 'Atualização de produto',
      entidade: 'produto',
      idRegistro: 'id',
    })(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    res.emit('finish');
    await new Promise((resolve) => setImmediate(resolve));

    expect(mocks.from).toHaveBeenCalledWith('auditoria_sistema');
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      id_usuario: 17,
      perfil_usuario: 'Gerente',
      acao: 'Atualização de produto',
      modulo: 'Estoque',
      entidade: 'produto',
      id_registro: '9',
      rota: '/api/produto/9',
      status_http: 200,
    }));
    expect(JSON.stringify(mocks.insert.mock.calls[0][0])).not.toContain('nao-deve-ser-gravada');
  });

  it('não registra rejeições de entrada com status 4xx', async () => {
    const req = { usuario: { id_usuario: 17 }, method: 'POST', originalUrl: '/api/produto', params: {}, get: () => null };
    const res = criarResposta(400);
    registrarAuditoria({ modulo: 'Estoque' })(req, res, vi.fn());
    res.emit('finish');
    await new Promise((resolve) => setImmediate(resolve));
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('registra falhas 5xx sem o corpo ou identificador vindo da requisição', () => {
    const req = { usuario: { id_usuario: 17 }, method: 'PATCH', originalUrl: '/api/pacote/9/status', body: { justificativa: 'texto privado' }, get: () => null };
    const res = criarResposta(503);
    const idRegistro = vi.fn(() => req.body.justificativa);
    registrarAuditoria({ modulo: 'Estoque', idRegistro, ignorar: () => true })(req, res, vi.fn());
    res.emit('finish');
    expect(idRegistro).not.toHaveBeenCalled();
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ id_usuario: 17, id_registro: null, status_http: 503 }));
    expect(JSON.stringify(mocks.insert.mock.calls[0][0])).not.toContain('texto privado');
  });

  it('registra operações do dispositivo sem associar a um usuário humano', async () => {
    const req = { method: 'POST', originalUrl: '/api/rfid/scan', body: { epc: 'EPC-123' }, params: {}, ip: '127.0.0.1', get: () => null };
    const res = criarResposta(200);
    registrarAuditoria({ modulo: 'RFID', acao: 'Captura de EPC', origemSistema: true })(req, res, vi.fn());
    res.emit('finish');
    await new Promise((resolve) => setImmediate(resolve));
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      id_usuario: null,
      perfil_usuario: 'Dispositivo RFID',
      modulo: 'RFID',
    }));
  });

  it('ignora operações sem usuário quando não são do dispositivo', async () => {
    const req = { method: 'POST', originalUrl: '/api/alguma-rota', params: {}, get: () => null };
    const res = criarResposta(200);
    registrarAuditoria({ modulo: 'Sistema' })(req, res, vi.fn());
    res.emit('finish');
    await new Promise((resolve) => setImmediate(resolve));
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('registra recusas do leitor com o funcionário associado, sem dados fora da lista permitida', async () => {
    const req = {
      leitorRfid: { id: 2 }, method: 'POST', originalUrl: '/api/rfid/dispositivo/excluir',
      params: {}, body: { id_pacote: 10, segredo: 'nao-gravar' }, ip: '10.0.0.9', get: () => 'ESP32',
    };
    const res = criarResposta(403);
    res.locals.auditoria = {
      id_usuario: 5, id_uso_leitor: 12, setor: 'Expedição', operador: 'Gil', epc: '04A1F00B',
      resultado: 'RECUSADA', motivo: 'SEM_PERMISSAO', segredo: 'nao-gravar',
    };
    registrarAuditoria({ modulo: 'Estoque', acao: 'Exclusão', origemSistema: true, registrarRecusas: true, idRegistro: (r) => r.body.id_pacote })(req, res, vi.fn());
    res.emit('finish');
    await new Promise((resolve) => setImmediate(resolve));
    const registro = mocks.insert.mock.calls[0][0];
    expect(registro).toMatchObject({
      id_usuario: 5, perfil_usuario: 'Dispositivo RFID', id_leitor: 2, id_uso_leitor: 12, status_http: 403, id_registro: '10',
      detalhes: { setor: 'Expedição', operador: 'Gil', epc: '04A1F00B', resultado: 'RECUSADA', motivo: 'SEM_PERMISSAO' },
    });
    expect(JSON.stringify(registro)).not.toContain('nao-gravar');
  });

  it('sem a opção de recusas, um 403 do leitor não é registrado', async () => {
    const req = { leitorRfid: { id: 2 }, method: 'POST', originalUrl: '/x', params: {}, get: () => null };
    const res = criarResposta(403);
    registrarAuditoria({ origemSistema: true })(req, res, vi.fn());
    res.emit('finish');
    await new Promise((resolve) => setImmediate(resolve));
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});

