import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import exceljs from 'exceljs';
import jwt from 'jsonwebtoken';
import exportRoutes from './exportRoutes.js';
import relatorioRoutes from './relatorioRoutes.js';
import supabase from '../config/supabase.js';
import { buscarUsuarioPorId } from '../models/usuarioModel.js';

const JWT_TESTE = vi.hoisted(() => {
  const segredo = 'teste-de-rotas-relatorio';
  process.env.JWT_SECRET = segredo;
  return segredo;
});

vi.mock('../config/supabase.js', () => ({
  default: {
    from: vi.fn(),
    storage: { from: vi.fn(() => ({
      upload: vi.fn(async () => ({})),
      getPublicUrl: vi.fn(() => ({ data: { publicUrl: 'https://example.invalid/relatorio' } })),
    })) },
  },
}));

vi.mock('../models/usuarioModel.js', () => ({ buscarUsuarioPorId: vi.fn() }));

const app = express();
app.use('/api/export', exportRoutes);
app.use('/api/relatorio', relatorioRoutes);

const autorizar = requisicao =>
  requisicao.set('Authorization', `Bearer ${jwt.sign({ id_usuario: 1 }, JWT_TESTE, { expiresIn: '5m' })}`);

const periodo = { dataInicio: '2025-04-01', dataFim: '2025-04-30' };
const loteVencido = {
  id_lote: 7,
  codigo_lote: 'LT-7',
  data_validade: '2025-04-16',
  produto: { nome: 'Pão integral' },
};

const consulta = (registros) => {
  const operacoes = {
    select: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn(async (inicio, fim) => ({ data: registros.slice(inicio, fim + 1) })),
    insert: vi.fn(async () => ({})),
  };
  return operacoes;
};

let pacotes;
let movimentacoes;

beforeEach(() => {
  vi.clearAllMocks();
  buscarUsuarioPorId.mockResolvedValue({ id_perfil: 2, ativo: true, perfil: { nome: 'Gerente' } });
  pacotes = consulta([{ id_pacote: 9, lote: loteVencido }]);
  movimentacoes = consulta([{
    id_movimentacao: 5,
    tipo_movimentacao: 'Entrada',
    data_hora: '2025-04-30T23:57:59.500',
    pacote: { lote: loteVencido },
  }]);

  supabase.from.mockImplementation(tabela => ({
    pacote: pacotes,
    movimentacao_estoque: movimentacoes,
  }[tabela] ?? consulta([])));
});

const carregarBinario = (res, callback) => {
  const partes = [];
  res.on('data', parte => partes.push(parte));
  res.on('end', () => callback(null, Buffer.concat(partes)));
  res.on('error', callback);
};

describe('relatórios de movimentações', () => {
  it('bloqueia sem sessão e perfil desconhecido; o Operador gera prévia e planilha', async () => {
    expect((await request(app).get('/api/export/inventario')).status).toBe(401);

    buscarUsuarioPorId.mockResolvedValue({ id_perfil: 9, ativo: true, perfil: { nome: 'Visitante' } });
    expect((await autorizar(request(app).get('/api/relatorio/preview')).query(periodo)).status).toBe(403);
    expect((await autorizar(request(app).get('/api/export/inventario')).query(periodo)).status).toBe(403);
    expect(supabase.from).not.toHaveBeenCalled();

    buscarUsuarioPorId.mockResolvedValue({ id_perfil: 3, ativo: true, perfil: { nome: 'Operador' } });
    const filtros = { ...periodo, tipo: 'Perda' };
    const previa = await autorizar(request(app).get('/api/relatorio/preview')).query(filtros);
    expect(previa.status).toBe(200);
    expect(previa.body.total).toBe(1);
    const excel = await autorizar(request(app).get('/api/export/inventario'))
      .query({ ...filtros, formato: 'EXCEL' })
      .buffer().parse(carregarBinario);
    expect(excel.status).toBe(200);
  });

  it('rejeita datas inválidas, período invertido e formato desconhecido', async () => {
    const dataInvalida = await autorizar(request(app).get('/api/relatorio/preview'))
      .query({ ...periodo, dataFim: '2025-02-30' });
    const periodoInvertido = await autorizar(request(app).get('/api/export/inventario'))
      .query({ ...periodo, dataFim: '2025-03-31' });
    const formatoInvalido = await autorizar(request(app).get('/api/export/inventario'))
      .query({ ...periodo, formato: 'CSV' });

    expect(dataInvalida.status).toBe(400);
    expect(periodoInvertido.status).toBe(400);
    expect(formatoInvalido.status).toBe(400);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('usa as mesmas perdas na prévia e na planilha Excel', async () => {
    const filtros = { ...periodo, tipo: 'Perda' };
    const previa = await autorizar(request(app).get('/api/relatorio/preview')).query(filtros);
    expect(previa.status).toBe(200);
    expect(previa.body.total).toBe(1);
    expect(previa.body.resumo.Perda).toBe(1);
    expect(previa.body.movimentacoes[0]).toMatchObject({
      tipo_movimentacao: 'Perda',
      pacote: { lote: loteVencido },
    });

    const excel = await autorizar(request(app).get('/api/export/inventario'))
      .query({ ...filtros, formato: 'EXCEL' })
      .buffer().parse(carregarBinario);

    expect(excel.status).toBe(200);
    expect(excel.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const workbook = new exceljs.Workbook();
    await workbook.xlsx.load(excel.body);
    const planilha = workbook.getWorksheet('Relatório');
    // Cabeçalho, a perda e a linha de total de unidades.
    expect(planilha.rowCount).toBe(3);
    expect(planilha.getRow(2).values.slice(2, 5)).toEqual(['Perda', 'Pão integral', 'LT-7']);
    expect(pacotes.in).toHaveBeenCalledWith('status', ['EM_ESTOQUE', 'SEPARADO']);
    expect(pacotes.lte).toHaveBeenCalledWith('lote.data_validade', periodo.dataFim);
    expect(supabase.from).not.toHaveBeenCalledWith('movimentacao_estoque');
  });

  it('inclui movimentações e perdas e gera um PDF válido para o mesmo período', async () => {
    const previa = await autorizar(request(app).get('/api/relatorio/preview')).query(periodo);
    expect(previa.status).toBe(200);
    expect(previa.body.total).toBe(2);
    expect(previa.body.resumo).toEqual({ Entrada: 1, Saída: 0, Transferência: 0, Perda: 1 });
    expect(previa.body.movimentacoes[0].data_hora).toBe('2025-04-30T23:57:59.500Z');
    expect(movimentacoes.gte).toHaveBeenCalledWith('data_hora', '2025-04-01T03:00:00.000Z');
    expect(movimentacoes.lt).toHaveBeenCalledWith('data_hora', '2025-05-01T03:00:00.000Z');

    const pdf = await autorizar(request(app).get('/api/export/inventario'))
      .query({ ...periodo, formato: 'PDF' })
      .buffer().parse(carregarBinario);

    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('pagina os resultados e limita a prévia a 100 linhas', async () => {
    const entradas = Array.from({ length: 501 }, (_, indice) => ({
      id_movimentacao: indice + 1,
      tipo_movimentacao: 'Entrada',
      data_hora: '2025-04-30T23:57:59Z',
    }));
    movimentacoes.range.mockImplementation(async (inicio, fim) => ({ data: entradas.slice(inicio, fim + 1) }));

    const previa = await autorizar(request(app).get('/api/relatorio/preview'))
      .query({ ...periodo, tipo: 'Entrada' });

    expect(previa.status).toBe(200);
    expect(previa.body.total).toBe(501);
    expect(previa.body.resumo.Entrada).toBe(501);
    expect(previa.body.movimentacoes).toHaveLength(100);
    expect(movimentacoes.range.mock.calls).toEqual([[0, 499], [500, 999]]);
    expect(movimentacoes.eq).toHaveBeenCalledWith('tipo_movimentacao', 'Entrada');
  });
});
