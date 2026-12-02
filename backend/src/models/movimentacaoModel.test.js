import { beforeEach, describe, expect, it, vi } from 'vitest';
import supabase from '../config/supabase.js';
import { listarMovimentacoes } from './movimentacaoModel.js';

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));

const consultaCom = (data) => {
  const consulta = {
    then: (resolver) => resolver({ data, error: null }),
  };
  for (const metodo of ['select', 'order', 'eq', 'gte', 'lt', 'in']) consulta[metodo] = vi.fn(() => consulta);
  return consulta;
};

const prepararTabelas = ({ movimentacoes = [], eventos = [], pacotes = [] } = {}) => {
  const consultas = {
    movimentacao_estoque: consultaCom(movimentacoes),
    historico_cadastro_rfid: consultaCom(eventos),
    pacote: consultaCom(pacotes),
  };
  supabase.from.mockImplementation((tabela) => consultas[tabela]);
  return consultas;
};

describe('histórico de movimentações', () => {
  beforeEach(() => vi.clearAllMocks());

  it('marca como UTC o horário gravado sem fuso', async () => {
    prepararTabelas({ movimentacoes: [
      { id_movimentacao: 1, data_hora: '2026-12-02T22:10:00' },
      { id_movimentacao: 2, data_hora: '2026-12-02T22:09:00.123456' },
      { id_movimentacao: 3, data_hora: '2026-12-02T22:08:00+00:00' },
    ] });

    const lista = await listarMovimentacoes();

    expect(lista.map(m => m.data_hora)).toEqual([
      '2026-12-02T22:10:00Z', '2026-12-02T22:09:00.123456Z', '2026-12-02T22:08:00+00:00',
    ]);
    // 22:10 UTC = 19:10 em Brasília, independentemente do fuso do computador.
    expect(new Date(lista[0].data_hora).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' }))
      .toBe('19:10:00');
  });

  it('filtra o dia de Brasília pelo intervalo UTC correspondente', async () => {
    const { movimentacao_estoque: consulta } = prepararTabelas();

    await listarMovimentacoes({ data_inicio: '2026-12-02', data_fim: '2026-12-02' });

    expect(consulta.gte).toHaveBeenCalledWith('data_hora', '2026-12-02T03:00:00.000Z');
    expect(consulta.lt).toHaveBeenCalledWith('data_hora', '2026-12-03T03:00:00.000Z');
  });

  it('pede a data de fabricação do pacote e do lote', async () => {
    const { movimentacao_estoque: consulta } = prepararTabelas();
    await listarMovimentacoes();
    const campos = consulta.select.mock.calls[0][0];
    expect(campos.match(/data_fabricacao/g)).toHaveLength(2);
  });

  it('mostra a exclusão do pacote junto das movimentações, da mais recente para a mais antiga', async () => {
    prepararTabelas({
      movimentacoes: [{ id_movimentacao: 7, tipo_movimentacao: 'Entrada', id_pacote: 5, data_hora: '2026-12-02T20:00:00' }],
      eventos: [{
        id_evento: 3, acao: 'EXCLUSAO', id_pacote: 5, id_produto: 1, produto: 'Pão', id_usuario: 2,
        operador: 'Joana', data_hora: '2026-12-02T21:30:00+00:00', usuario: { nome: 'Joana', email: 'j@x.com' },
      }],
      pacotes: [{ id_pacote: 5, status: 'EXCLUIDO', lote: { codigo_lote: 'L1', produto: { nome: 'Pão' } } }],
    });

    const lista = await listarMovimentacoes();

    expect(lista.map(m => [m.id_movimentacao, m.tipo_movimentacao])).toEqual([['evento-3', 'Exclusão'], [7, 'Entrada']]);
    expect(lista[0]).toMatchObject({ data_hora: '2026-12-02T21:30:00.000Z', usuario: { nome: 'Joana' }, pacote: { status: 'EXCLUIDO' } });
  });

  it('o filtro "Exclusão" consulta só o histórico RFID', async () => {
    const consultas = prepararTabelas({ eventos: [] });

    await listarMovimentacoes({ tipo: 'Exclusão' });

    expect(consultas.historico_cadastro_rfid.in).toHaveBeenCalledWith('acao', ['EXCLUSAO']);
    expect(consultas.movimentacao_estoque.select).not.toHaveBeenCalled();
  });

  it('uma falha nas exclusões não esconde as movimentações', async () => {
    const consultas = prepararTabelas({ movimentacoes: [{ id_movimentacao: 1, data_hora: '2026-12-02T20:00:00' }] });
    consultas.historico_cadastro_rfid.then = (resolver) => resolver({ data: null, error: { message: 'coluna ausente' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await listarMovimentacoes()).toHaveLength(1);
  });
});
