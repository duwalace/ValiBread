import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../models/estoqueModel.js', () => ({
  listarPacotes: vi.fn(),
  criarPacote: vi.fn(),
  atualizarPacoteStatus: vi.fn(),
  deletarPacote: vi.fn(),
}));

import { atualizarPacoteStatus, deletarPacote } from '../models/estoqueModel.js';
import { atualizarStatus, deletar } from './pacoteController.js';

const criarResposta = () => {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
};

describe('pacoteController.atualizarStatus', () => {
  beforeEach(() => vi.clearAllMocks());

  it('encaminha usuário autenticado para a atualização transacional', async () => {
    const pacote = { id_pacote: 42, status: 'SEPARADO' };
    atualizarPacoteStatus.mockResolvedValue(pacote);
    const req = {
      params: { id: '42' },
      body: { status: 'SEPARADO' },
      usuario: { id_usuario: 7 },
    };
    const res = criarResposta();

    await atualizarStatus(req, res);

    expect(atualizarPacoteStatus).toHaveBeenCalledWith(42, 'SEPARADO', 7);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(pacote);
  });

  it('rejeita identificador inválido antes de acessar o banco', async () => {
    const req = { params: { id: 'abc' }, body: { status: 'EXPEDIDO' }, usuario: { id_usuario: 7 } };
    const res = criarResposta();

    await atualizarStatus(req, res);

    expect(atualizarPacoteStatus).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ erro: 'Identificador de pacote inválido.' });
  });

  it('retorna 404 quando o pacote não existe', async () => {
    atualizarPacoteStatus.mockRejectedValue({ code: 'P0002', message: 'Pacote não encontrado.' });
    const req = { params: { id: '999' }, body: { status: 'EXPEDIDO' }, usuario: { id_usuario: 7 } };
    const res = criarResposta();

    await atualizarStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('retorna 400 para transição inválida ou repetida', async () => {
    atualizarPacoteStatus.mockRejectedValue({ code: '22023', message: 'Transição não permitida.' });
    const req = { params: { id: '42' }, body: { status: 'SEPARADO' }, usuario: { id_usuario: 7 } };
    const res = criarResposta();

    await atualizarStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('não expõe detalhes internos em falhas inesperadas', async () => {
    atualizarPacoteStatus.mockRejectedValue(new Error('detalhe interno do banco'));
    const req = { params: { id: '42' }, body: { status: 'EXPEDIDO' }, usuario: { id_usuario: 7 } };
    const res = criarResposta();

    await atualizarStatus(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      erro: 'Não foi possível atualizar o pacote. Tente novamente.',
    });
  });
});

describe('pacoteController.deletar', () => {
  beforeEach(() => vi.clearAllMocks());

  it('retorna conflito quando o pacote possui histórico preservado', async () => {
    deletarPacote.mockRejectedValue({
      code: '55000',
      message: 'Este pacote possui histórico e não pode ser excluído.',
    });
    const req = { params: { id: '42' } };
    const res = criarResposta();

    await deletar(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      erro: 'Este pacote possui histórico e não pode ser excluído.',
    });
  });

  it('retorna 404 quando o pacote não existe', async () => {
    deletarPacote.mockRejectedValue({ code: 'P0002', message: 'Pacote não encontrado.' });
    const req = { params: { id: '999' } };
    const res = criarResposta();

    await deletar(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });
});
