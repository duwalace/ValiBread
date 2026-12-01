import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gerarRelatorioPersonalizado } from './exportService.js';
import { buscarRelatorioCompleto } from '../models/dashboardModel.js';

const { upload, inserirRegistro } = vi.hoisted(() => ({
  upload: vi.fn(),
  inserirRegistro: vi.fn(),
}));

vi.mock('../models/dashboardModel.js', () => ({ buscarRelatorioCompleto: vi.fn() }));

vi.mock('../config/supabase.js', () => ({
  default: {
    from: vi.fn(() => ({ insert: inserirRegistro })),
    storage: { from: vi.fn(() => ({
      upload,
    })) },
  },
}));

const filtros = { tipo: 'Entrada', dataInicio: '2026-04-01', dataFim: '2026-04-30' };
const linhas = [{
  tipo_movimentacao: 'Entrada',
  data_hora: '2026-04-15T10:00:00Z',
  pacote: {
    lote: {
      codigo_lote: 'LOTE-123',
      produto: { nome: 'Pão Francês' },
    },
  },
}];

beforeEach(() => {
  vi.clearAllMocks();
  buscarRelatorioCompleto.mockResolvedValue(linhas);
  upload.mockResolvedValue({});
  inserirRegistro.mockResolvedValue({});
});

describe('exportação de relatórios', () => {
  it('consulta os filtros selecionados e registra o arquivo para o usuário autenticado', async () => {
    await gerarRelatorioPersonalizado(filtros, 123, 'EXCEL');

    expect(buscarRelatorioCompleto).toHaveBeenCalledWith(filtros);
    const [nome, arquivo, opcoes] = upload.mock.calls[0];
    expect(nome).toMatch(/^Dashboard_Entrada_.*\.xlsx$/);
    expect(arquivo).toBeInstanceOf(Buffer);
    expect(opcoes.contentType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(inserirRegistro).toHaveBeenCalledWith([{
      id_usuario: 123,
      nome_arquivo: nome,
      url_arquivo: `storage://chatbot_exports/${nome}`,
    }]);
  });

  it('grava arquivos distintos para exportações simultâneas', async () => {
    await Promise.all([
      gerarRelatorioPersonalizado(filtros, 123, 'PDF'),
      gerarRelatorioPersonalizado(filtros, 456, 'PDF'),
    ]);

    const nomes = upload.mock.calls.map(([nome]) => nome);
    expect(nomes).toHaveLength(2);
    expect(new Set(nomes).size).toBe(nomes.length);
  });

  it('retorna o arquivo mesmo se o armazenamento do histórico estiver indisponível', async () => {
    upload.mockResolvedValueOnce({ error: { message: 'falha no armazenamento' } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const arquivo = await gerarRelatorioPersonalizado(filtros, 123, 'PDF');
      expect(arquivo.subarray(0, 5).toString()).toBe('%PDF-');
      expect(inserirRegistro).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});
