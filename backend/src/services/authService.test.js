import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('bcrypt', () => ({
  default: {
    genSalt: vi.fn().mockResolvedValue('salt-teste'),
    hash: vi.fn().mockResolvedValue('senha-hash'),
  },
}));

vi.mock('../models/usuarioModel.js', () => ({
  buscarUsuarioPorEmail: vi.fn(),
  buscarPerfilPorNome: vi.fn(),
  inserirUsuario: vi.fn(),
}));

import {
  buscarUsuarioPorEmail,
  buscarPerfilPorNome,
  inserirUsuario,
} from '../models/usuarioModel.js';
import { cadastrarUsuario } from './authService.js';

describe('cadastrarUsuario - perfil público', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    buscarPerfilPorNome.mockResolvedValue({
      id_perfil: 3,
      nome: 'Operador',
    });
    buscarUsuarioPorEmail.mockResolvedValue(null);
    inserirUsuario.mockImplementation(async (usuario) => ({
      id_usuario: 123,
      nome: usuario.nome,
      email: usuario.email,
      id_perfil: usuario.id_perfil,
    }));
  });

  it('atribui Operador mesmo quando o cliente tenta enviar perfil Administrador', async () => {
    await cadastrarUsuario(
      'Usuário de Teste',
      'teste-perfil@example.com',
      'senha-segura',
      1
    );

    expect(buscarPerfilPorNome).toHaveBeenCalledWith('Operador');
    expect(inserirUsuario).toHaveBeenCalledWith(
      expect.objectContaining({ id_perfil: 3 })
    );
    expect(inserirUsuario).not.toHaveBeenCalledWith(
      expect.objectContaining({ id_perfil: 1 })
    );
  });

  it('bloqueia o cadastro se o perfil Operador não estiver configurado', async () => {
    buscarPerfilPorNome.mockResolvedValue(null);

    await expect(
      cadastrarUsuario('Usuário de Teste', 'teste-perfil@example.com', 'senha-segura')
    ).rejects.toThrow('Perfil padrão de cadastro (Operador) não está configurado.');

    expect(inserirUsuario).not.toHaveBeenCalled();
  });
});
