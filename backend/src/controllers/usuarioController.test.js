import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('bcrypt', () => ({
  default: { hash: vi.fn().mockResolvedValue('senha-hash') },
}));

vi.mock('../models/usuarioModel.js', () => ({
  listarUsuarios: vi.fn(),
  buscarUsuarioPorId: vi.fn(),
  buscarSenhaUsuarioPorId: vi.fn(),
  atualizarUsuario: vi.fn(),
  deletarUsuario: vi.fn(),
  buscarUsuarioPorEmail: vi.fn(),
  inserirUsuario: vi.fn(),
  definirUsuarioAtivo: vi.fn(),
  redefinirSenhaUsuario: vi.fn(),
  atualizarSenhaPropria: vi.fn(),
}));

import bcrypt from 'bcrypt';
import { buscarUsuarioPorEmail, inserirUsuario, definirUsuarioAtivo } from '../models/usuarioModel.js';
import { criar, alterarStatus, deletar, redefinirSenhaAdmin } from './usuarioController.js';

const criarResposta = () => {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('criar usuário', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejeita senha com menos de 8 caracteres', async () => {
    const req = { body: { nome: 'João Silva', email: 'joao@empresa.com', senha: '1234567', id_perfil: 3 } };
    const res = criarResposta();

    await criar(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(buscarUsuarioPorEmail).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  it('rejeita função fora dos perfis permitidos', async () => {
    const req = { body: { nome: 'João Silva', email: 'joao@empresa.com', senha: 'senha123', id_perfil: 99 } };
    const res = criarResposta();

    await criar(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(buscarUsuarioPorEmail).not.toHaveBeenCalled();
  });

  it('retorna conflito quando o e-mail já existe', async () => {
    buscarUsuarioPorEmail.mockResolvedValue({ id_usuario: 2 });
    const req = { body: { nome: 'João Silva', email: 'JOAO@EMPRESA.COM', senha: 'senha123', id_perfil: 3 } };
    const res = criarResposta();

    await criar(req, res);

    expect(buscarUsuarioPorEmail).toHaveBeenCalledWith('joao@empresa.com');
    expect(res.status).toHaveBeenCalledWith(409);
    expect(inserirUsuario).not.toHaveBeenCalled();
  });

  it('normaliza os dados, criptografa a senha e não a devolve na resposta', async () => {
    buscarUsuarioPorEmail.mockResolvedValue(null);
    inserirUsuario.mockResolvedValue({
      id_usuario: 8,
      nome: 'João Silva',
      email: 'joao@empresa.com',
      senha: 'senha-hash',
      id_perfil: 3,
    });
    const req = { body: { nome: ' João Silva ', email: ' JOAO@EMPRESA.COM ', senha: 'senha123', id_perfil: '3' } };
    const res = criarResposta();

    await criar(req, res);

    expect(bcrypt.hash).toHaveBeenCalledWith('senha123', 10);
    expect(inserirUsuario).toHaveBeenCalledWith({
      nome: 'João Silva',
      email: 'joao@empresa.com',
      senha: 'senha-hash',
      id_perfil: 3,
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      id_usuario: 8,
      nome: 'João Silva',
      email: 'joao@empresa.com',
      id_perfil: 3,
    });
  });

  it('impede o administrador de desativar a própria conta', async () => {
    const req = { params: { id: '10' }, body: { ativo: false }, usuario: { id_usuario: 10 } };
    const res = criarResposta();

    await alterarStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(definirUsuarioAtivo).not.toHaveBeenCalled();
  });

  it('envia ao banco o executor autenticado ao desativar outro usuário', async () => {
    definirUsuarioAtivo.mockResolvedValue({ id_usuario: 11, ativo: false });
    const req = { params: { id: '11' }, body: { ativo: false }, usuario: { id_usuario: 10 } };
    const res = criarResposta();

    await alterarStatus(req, res);

    expect(definirUsuarioAtivo).toHaveBeenCalledWith(11, false, 10);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('impede o administrador de excluir a própria conta', async () => {
    const req = { params: { id: '10' }, usuario: { id_usuario: 10 } };
    const res = criarResposta();

    await deletar(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('valida a senha administrativa antes de gerar hash', async () => {
    const req = { params: { id: '11' }, body: { senha: '123' } };
    const res = criarResposta();

    await redefinirSenhaAdmin(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });
});
