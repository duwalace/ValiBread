import { describe, expect, it, vi } from 'vitest';
import { buscarInventarioFEFO, buscarMovimentacoesMesAtual } from '../models/dashboardModel.js';
import { listarAlertas } from '../models/estoqueModel.js';
import { obterDadosDashboard } from './dashboardService.js';

vi.mock('../models/dashboardModel.js', () => ({
  buscarInventarioFEFO: vi.fn(),
  buscarMovimentacoesMesAtual: vi.fn(),
}));
vi.mock('../models/estoqueModel.js', () => ({ listarAlertas: vi.fn() }));
vi.mock('../config/supabase.js', () => ({
  default: { from: () => ({ select: async () => ({ data: [], error: null }) }) },
}));

describe('inventário ativo do painel', () => {
  it('envia a quantidade e a fabricação de cada pacote', async () => {
    buscarInventarioFEFO.mockResolvedValue([
      {
        id_pacote: 1, status: 'EM_ESTOQUE', quantidade: 12, data_fabricacao: '2026-11-30',
        lote: { codigo_lote: 'RFID-1', data_fabricacao: '2026-11-28', data_validade: null, produto: { nome: 'Pão' } },
        rfid_etiqueta: [{ epc: 'AA11', status: 'ATIVO' }],
      },
      {
        id_pacote: 2, status: 'EM_ESTOQUE', quantidade: 0, data_fabricacao: null,
        lote: { codigo_lote: 'ANTIGO', data_fabricacao: '2026-11-20', data_validade: null, produto: { nome: 'Bolo' } },
        rfid_etiqueta: [],
      },
    ]);
    buscarMovimentacoesMesAtual.mockResolvedValue([]);
    listarAlertas.mockResolvedValue({ registros: [], total: 0 });

    const { inventarioAtivoFEFO } = await obterDadosDashboard({});

    expect(inventarioAtivoFEFO.map(({ idPacote, quantidade, dataFabricacao }) => ({ idPacote, quantidade, dataFabricacao })))
      .toEqual([
        { idPacote: 1, quantidade: 12, dataFabricacao: '30/11/2026' },
        { idPacote: 2, quantidade: null, dataFabricacao: '20/11/2026' },
      ]);
  });
});
