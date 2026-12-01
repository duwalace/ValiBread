import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../models/usuarioModel.js', () => ({
  buscarUsuarioPorId: vi.fn(),
}));

import { buscarUsuarioPorId } from '../models/usuarioModel.js';
import { autorizarPerfis } from './roleMiddleware.js';

const criarResposta = () => {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('autorizarPerfis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('permite Administrador consultando o perfil atual no banco', async () => {
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 10,
      perfil: { nome: 'Administrador' },
    });
    const req = { usuario: { id_usuario: 10, nome_perfil: 'Operador' } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador')(req, res, next);

    expect(buscarUsuarioPorId).toHaveBeenCalledWith(10);
    expect(next).toHaveBeenCalledOnce();
    expect(req.usuario.perfilAtual).toBe('Administrador');
    expect(res.status).not.toHaveBeenCalled();
  });

  it('bloqueia Operador mesmo que o JWT antigo diga Administrador', async () => {
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 11,
      perfil: { nome: 'Operador' },
    });
    const req = { usuario: { id_usuario: 11, nome_perfil: 'Administrador' } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('permite Operador no fluxo operacional de recebimento RFID', async () => {
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 14,
      perfil: { nome: 'Operador' },
    });
    const req = { usuario: { id_usuario: 14 } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador', 'Gerente', 'Operador')(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.usuario.perfilAtual).toBe('Operador');
    expect(res.status).not.toHaveBeenCalled();
  });

  it('bloqueia Operador nas operações administrativas de estoque', async () => {
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 15,
      perfil: { nome: 'Operador' },
    });
    const req = { usuario: { id_usuario: 15 } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador', 'Gerente')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('permite Gerente nas operações administrativas de estoque', async () => {
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 16,
      perfil: { nome: 'Gerente' },
    });
    const req = { usuario: { id_usuario: 16 } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador', 'Gerente')(req, res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(req.usuario.perfilAtual).toBe('Gerente');
    expect(res.status).not.toHaveBeenCalled();
  });

  it('nega acesso se o usuário da sessão não existe mais', async () => {
    buscarUsuarioPorId.mockResolvedValue(null);
    const req = { usuario: { id_usuario: 12 } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('bloqueia uma conta inativa mesmo que o JWT ainda seja válido', async () => {
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 18,
      ativo: false,
      perfil: { nome: 'Administrador' },
    });
    const req = { usuario: { id_usuario: 18, nome_perfil: 'Administrador' } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('retorna 503 quando não consegue consultar as permissões', async () => {
    buscarUsuarioPorId.mockRejectedValue(new Error('banco indisponível'));
    const req = { usuario: { id_usuario: 13 } };
    const res = criarResposta();
    const next = vi.fn();

    await autorizarPerfis('Administrador')(req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
});
