import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('jsonwebtoken', () => ({
  default: { verify: vi.fn() },
}));
vi.mock('../models/usuarioModel.js', () => ({
  buscarUsuarioPorId: vi.fn(),
}));

import jwt from 'jsonwebtoken';
import { buscarUsuarioPorId } from '../models/usuarioModel.js';

let autenticar;

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret';
  ({ autenticar } = await import('./authMiddleware.js'));
});

const criarResposta = () => {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('autenticar', () => {
  const exp = Math.floor(Date.now() / 1000) + 60;
  beforeEach(() => vi.clearAllMocks());

  it('rejeita requisição sem token', async () => {
    const req = { headers: {} };
    const res = criarResposta();
    const next = vi.fn();

    await autenticar(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('permite conta ativa e atualiza o perfil a partir do banco', async () => {
    jwt.verify.mockReturnValue({ id_usuario: 7, id_perfil: 3, nome_perfil: 'Operador', exp });
    buscarUsuarioPorId.mockResolvedValue({
      id_usuario: 7, id_perfil: 1, ativo: true, perfil: { nome: 'Administrador' },
    });
    const req = { headers: { authorization: 'Bearer token-valido' } };
    const res = criarResposta();
    const next = vi.fn();

    await autenticar(req, res, next);

    expect(req.usuario.id_perfil).toBe(1);
    expect(req.usuario.nome_perfil).toBe('Administrador');
    expect(next).toHaveBeenCalledOnce();
  });

  it('rejeita credencial sem expiração antes de buscar a conta', async () => {
    jwt.verify.mockReturnValue({ id_usuario: 7 });
    const res = criarResposta();
    await autenticar({ headers: { authorization: 'Bearer token-sem-data' } }, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(jwt.verify).toHaveBeenCalledWith('token-sem-data', 'test-secret', { algorithms: ['HS256'] });
    expect(buscarUsuarioPorId).not.toHaveBeenCalled();
  });

  it('revoga token ainda válido quando a conta foi desativada', async () => {
    jwt.verify.mockReturnValue({ id_usuario: 8, exp });
    buscarUsuarioPorId.mockResolvedValue({ id_usuario: 8, ativo: false });
    const req = { headers: { authorization: 'Bearer token-valido' } };
    const res = criarResposta();
    const next = vi.fn();

    await autenticar(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('retorna 503 se não conseguir validar a conta no banco', async () => {
    jwt.verify.mockReturnValue({ id_usuario: 9, exp });
    buscarUsuarioPorId.mockRejectedValue(new Error('banco indisponível'));
    const req = { headers: { authorization: 'Bearer token-valido' } };
    const res = criarResposta();
    const next = vi.fn();

    await autenticar(req, res, next);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
});
