import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../config/supabase.js', () => ({ default: { rpc: (...args) => rpc(...args) } }));
vi.mock('../models/estoqueModel.js', () => ({
  listarPacotes: vi.fn(), criarPacote: vi.fn(), atualizarPacoteStatus: vi.fn(), deletarPacote: vi.fn(),
}));

const { criarManual } = await import('./pacoteController.js');

const resposta = () => {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
};
const corpoValido = {
  id_produto: 3, codigo_lote: ' L-10 ', quantidade: 12, id_local: 2, data_fabricacao: '2026-12-01', data_validade: '',
};

describe('cadastro manual do Estoque', () => {
  beforeEach(() => rpc.mockReset());

  it('chama a função que grava lote, pacote, Entrada e histórico juntos', async () => {
    rpc.mockResolvedValue({ data: { pacote: { id_pacote: 9 } }, error: null });
    const res = resposta();
    await criarManual({ body: corpoValido, usuario: { id_usuario: 7 } }, res);

    expect(rpc).toHaveBeenCalledWith('estoque_cadastrar_manual', {
      p_usuario: 7, p_produto: 3, p_codigo_lote: 'L-10', p_quantidade: 12, p_local: 2,
      p_fabricacao: '2026-12-01', p_validade: null,
    });
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('recusa sem quantidade ou sem local, sem chamar o banco', async () => {
    for (const corpo of [{ ...corpoValido, quantidade: 0 }, { ...corpoValido, id_local: undefined }, { ...corpoValido, codigo_lote: '  ' }]) {
      const res = resposta();
      await criarManual({ body: corpo, usuario: { id_usuario: 7 } }, res);
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it('repassa a mensagem de validação do banco', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'A data de fabricação não pode ser no futuro.' } });
    const res = resposta();
    await criarManual({ body: corpoValido, usuario: { id_usuario: 7 } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ erro: 'A data de fabricação não pode ser no futuro.' });
  });
});
