import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../config/supabase.js', () => ({ default: supabase }));
vi.mock('../middlewares/auditMiddleware.js', () => ({ registrarAuditoria: () => (_req, _res, next) => next() }));
const { para, emitir } = vi.hoisted(() => ({ para: vi.fn(), emitir: vi.fn() }));
vi.mock('../server.js', () => ({ io: { to: para } }));

import dispositivoRoutes from './dispositivoRoutes.js';
import { listarAlertas } from '../models/estoqueModel.js';

const app = express();
app.use(express.json());
app.use('/api/rfid/dispositivo', dispositivoRoutes);

const chave = 'a'.repeat(64);
const credencial = {
  id_leitor: 3,
  chave_sha256: createHash('sha256').update(chave).digest('hex'),
  leitor_rfid: { status: 'ATIVO' },
};
const base = '/api/rfid/dispositivo';
const requisitar = (rota) => request(app).post(base + rota).set({ 'X-Reader-Id': '3', 'X-Api-Key': chave });
const selecao = { epc: '04a1f00b', id_rfid: 8, id_pacote: 10, confirmado: true };
const exclusao = { ...selecao, id_uso: 12 };
const consulta = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  ilike: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  // A consulta termina em limit() e devolve todas as linhas da etiqueta; maybeSingle guarda a resposta.
  limit: vi.fn(() => consulta.maybeSingle()),
  maybeSingle: vi.fn(),
};
const uso = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
};
const pendente = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn() };
let permiteExclusao = true;
const associacao = (perfil = 'Gerente', ativo = true) => ({
  data: { id_uso: 12, id_usuario: 5, operador: 'Gil', setor: 'Expedição', funcionario: { ativo, perfil: { nome: perfil } } },
});
const pacoteEmEstoque = { data: {
  id_rfid: 8, epc: '04A1F00B', pacote: { id_pacote: 10, quantidade: 1, status: 'EM_ESTOQUE', lote: { produto: { nome: 'Pão' } } },
} };

beforeEach(() => {
  vi.clearAllMocks();
  para.mockReturnValue({ emit: emitir });
  permiteExclusao = true;
  uso.maybeSingle.mockResolvedValue({ data: null });
  pendente.maybeSingle.mockResolvedValue({ data: null });
  supabase.from.mockImplementation((tabela) => {
    if (tabela === 'rfid_etiqueta') return consulta;
    if (tabela === 'cadastro_rfid_pendente') return pendente;
    if (tabela === 'rfid_uso_leitor') return uso;
    expect(tabela).toBe('rfid_dispositivo_credencial');
    return { select: (campos) => ({ eq: () => ({ maybeSingle: async () => ({
      data: campos === 'permite_exclusao' ? { permite_exclusao: permiteExclusao } : credencial,
    }) }) }) };
  });
});

describe('Leitor RFID com LCD', () => {
  it('consulta os campos do pacote e usa a primeira entrada, sem confundir lote com local', async () => {
    consulta.maybeSingle.mockResolvedValue({ data: {
      id_rfid: 8, epc: '04A1F00B',
      pacote: {
        id_pacote: 10, status: 'SEPARADO', quantidade: 12, lote_fabricacao: '07',
        setor: 'Estoque', local_armazenamento: { localizacao: 'Estoque A' },
        lote: { codigo_lote: 'RFID-2026', data_validade: '2026-12-09', produto: { nome: 'Pão francês' } },
        movimentacao_estoque: [{ data_hora: '2026-12-03T01:12:00' }],
      },
    } });
    const resposta = await requisitar('/consultar').send({ epc: selecao.epc });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({
      epc: '04A1F00B', id_rfid: 8, id_pacote: 10, produto: 'Pão francês',
      quantidade: 12, setor: 'Estoque', lote: '07', situacao: 'SEPARADO',
      data_entrada: '2026-12-02', data_validade: '2026-12-09',
    });
    expect(consulta.eq).toHaveBeenCalledWith('epc', '04A1F00B');
    expect(consulta.ilike).toHaveBeenCalledWith('pacote.movimentacao_estoque.tipo_movimentacao', 'Entrada');
    expect(consulta.order).toHaveBeenCalledWith('data_hora', {
      referencedTable: 'pacote.movimentacao_estoque', ascending: true,
    });
    expect(consulta.limit).toHaveBeenCalledWith(1, { referencedTable: 'pacote.movimentacao_estoque' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('retorna 404 para tag sem registro e preserva datas ausentes', async () => {
    consulta.maybeSingle.mockResolvedValueOnce({ data: null });
    const semVinculo = await requisitar('/consultar').send({ epc: selecao.epc });
    expect(semVinculo.status).toBe(404);
    expect(semVinculo.body.codigo).toBe('TAG_SEM_VINCULO');
    consulta.maybeSingle.mockResolvedValueOnce({ data: {
      id_rfid: 8, epc: '04A1F00B', pacote: {
        id_pacote: 10, quantidade: 0, status: 'EXPEDIDO', setor: 'Expedição',
        lote: { codigo_lote: 'LOTE-1', produto: { nome: 'Pão francês' } }, movimentacao_estoque: [],
        local_armazenamento: { codigo: 'P01', localizacao: 'Prateleira 1' },
      },
    } });
    const resposta = await requisitar('/consultar').send({ epc: selecao.epc });
    expect(resposta.body).toMatchObject({
      data_entrada: null, data_validade: null, setor: 'Expedição', lote: 'P01',
    });
  });

  it('etiqueta reutilizada: mostra o pacote atual, não o excluído', async () => {
    const excluido = { ...pacoteEmEstoque.data, id_rfid: 2, status: 'INATIVO', pacote: { ...pacoteEmEstoque.data.pacote, id_pacote: 4, status: 'EXCLUIDO' } };
    consulta.maybeSingle.mockResolvedValue({ data: [excluido, pacoteEmEstoque.data] });
    uso.maybeSingle.mockResolvedValue(associacao('Operador'));
    const resposta = await requisitar('/consultar').send({ epc: selecao.epc, operacao: 'saida' });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id_rfid: pacoteEmEstoque.data.id_rfid, id_pacote: pacoteEmEstoque.data.pacote.id_pacote });
  });

  it('no modo Leitura, um pacote excluído não aparece como produto', async () => {
    consulta.maybeSingle.mockResolvedValue({ data: { ...pacoteEmEstoque.data, status: 'INATIVO', pacote: { ...pacoteEmEstoque.data.pacote, status: 'EXCLUIDO' } } });
    const resposta = await requisitar('/consultar').send({ epc: selecao.epc, operacao: 'leitura' });
    expect(resposta.status).toBe(409);
    expect(resposta.body.codigo).toBe('JA_EXCLUIDO');
    expect(resposta.body.produto).toBeUndefined();
  });

  it('a etiqueta lida em qualquer modo aparece na Leitura Avulsa de quem está com o leitor', async () => {
    consulta.maybeSingle.mockResolvedValue(pacoteEmEstoque);
    uso.maybeSingle.mockResolvedValue(associacao('Operador'));
    expect((await requisitar('/consultar').send({ epc: selecao.epc, operacao: 'saida' })).status).toBe(200);
    expect(para).toHaveBeenCalledWith(['rfid:leitor:3', 'rfid:usuario:5']);
    expect(emitir).toHaveBeenCalledWith('rfid:scan', expect.objectContaining({
      epc: '04A1F00B', id_leitor: 3, ja_cadastrado: true, origem: 'saida',
    }));
  });

  it('diz que a etiqueta está na fila do painel em vez de "sem vínculo"', async () => {
    consulta.maybeSingle.mockResolvedValueOnce({ data: null });
    pendente.maybeSingle.mockResolvedValueOnce({ data: { id: 'envio-1', id_leitor: 3 } });
    const resposta = await requisitar('/consultar').send({ epc: '04:a1:f0:0b' });
    expect(resposta.status).toBe(404);
    expect(resposta.body.codigo).toBe('TAG_EM_ESPERA');
    // O EPC chega ao banco no mesmo formato usado pelo cadastro.
    expect(consulta.eq).toHaveBeenCalledWith('epc', '04A1F00B');
    expect(pendente.eq).toHaveBeenCalledWith('epc', '04A1F00B');
  });

  it.each([
    ['sem associação', { data: null }, true, 'SEM_ASSOCIACAO', 403],
    ['funcionário inativo', associacao('Gerente', false), true, 'FUNCIONARIO_INATIVO', 403],
    ['leitor sem autorização de exclusão', associacao('Gerente'), false, 'EXCLUSAO_NAO_PERMITIDA', 403],
    ['operador associado', associacao('Operador'), true, 'SEM_PERMISSAO', 403],
  ])('recusa a consulta de exclusão: %s', async (_caso, vigente, permite, codigo, status) => {
    consulta.maybeSingle.mockResolvedValue(pacoteEmEstoque);
    uso.maybeSingle.mockResolvedValue(vigente);
    permiteExclusao = permite;
    const resposta = await requisitar('/consultar').send({ epc: selecao.epc, operacao: 'exclusao' });
    expect(resposta.status).toBe(status);
    expect(resposta.body.codigo).toBe(codigo);
  });

  it('libera a confirmação de exclusão com gerente associado e devolve a associação', async () => {
    consulta.maybeSingle.mockResolvedValue(pacoteEmEstoque);
    uso.maybeSingle.mockResolvedValue(associacao('Gerente'));
    // O formato antigo { exclusao: true } continua aceito pelo firmware já gravado.
    const resposta = await requisitar('/consultar').send({ epc: selecao.epc, exclusao: true });
    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id_uso: 12, operador: 'Gil', setor_uso: 'Expedição' });
    expect(uso.eq).toHaveBeenCalledWith('id_leitor', 3);
    expect(uso.is).toHaveBeenCalledWith('encerrado_em', null);
  });

  it('não pede confirmação para pacote já excluído ou fora do estoque', async () => {
    uso.maybeSingle.mockResolvedValue(associacao('Operador'));
    consulta.maybeSingle.mockResolvedValueOnce({ data: { ...pacoteEmEstoque.data, pacote: { ...pacoteEmEstoque.data.pacote, status: 'EXCLUIDO' } } });
    expect((await requisitar('/consultar').send({ epc: selecao.epc, operacao: 'saida' })).body.codigo).toBe('JA_EXCLUIDO');
    consulta.maybeSingle.mockResolvedValueOnce({ data: { ...pacoteEmEstoque.data, pacote: { ...pacoteEmEstoque.data.pacote, status: 'EXPEDIDO' } } });
    expect((await requisitar('/consultar').send({ epc: selecao.epc, operacao: 'saida' })).body.codigo).toBe('FORA_DO_ESTOQUE');
  });

  it.each([
    ['/saida', 'rfid_dispositivo_registrar_saida', {}],
    ['/excluir', 'rfid_dispositivo_excluir_pacote', { p_contexto: expect.objectContaining({ rota: '/api/rfid/dispositivo/excluir', metodo: 'POST' }) }],
  ])('exige credencial, confirmação e associação em %s', async (rota, rpc, extras) => {
    expect((await request(app).post(base + rota).send(exclusao)).status).toBe(401);
    expect((await requisitar(rota).send({ epc: selecao.epc })).status).toBe(400);
    expect((await requisitar(rota).send({ ...exclusao, confirmado: 'true' })).status).toBe(400);
    expect((await requisitar(rota).send({ ...exclusao, id_rfid: 0 })).status).toBe(400);
    const semUso = await requisitar(rota).send(selecao);
    expect(semUso.status).toBe(400);
    expect(semUso.body.codigo).toBe('SEM_ASSOCIACAO');
    expect(supabase.rpc).not.toHaveBeenCalled();

    const resultado = { sucesso: true, epc: '04A1F00B', id_rfid: 8, id_pacote: 10, repetida: false };
    supabase.rpc.mockResolvedValueOnce({ data: resultado });
    const resposta = await requisitar(rota).send(exclusao);
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual(resultado);
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith(rpc, {
      p_epc: '04A1F00B', p_id_rfid: 8, p_id_pacote: 10, p_id_leitor: 3, p_id_uso: 12, ...extras,
    });
  });

  it('repassa ao LCD o motivo da recusa enviado pelo banco', async () => {
    supabase.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'Sem permissão.', hint: 'EXCLUSAO_NAO_PERMITIDA' } });
    const negado = await requisitar('/excluir').send(exclusao);
    expect(negado.status).toBe(403);
    expect(negado.body).toEqual({ erro: 'Sem permissão.', codigo: 'EXCLUSAO_NAO_PERMITIDA' });
    supabase.rpc.mockResolvedValueOnce({ error: { code: '55000', message: 'Seleção alterada.', hint: 'ASSOCIACAO_ALTERADA' } });
    const alterada = await requisitar('/excluir').send(exclusao);
    expect(alterada.status).toBe(409);
    expect(alterada.body.codigo).toBe('ASSOCIACAO_ALTERADA');
    supabase.rpc.mockResolvedValueOnce({ error: { code: 'XX000', message: 'detalhe interno' } });
    const falha = await requisitar('/excluir').send(exclusao);
    expect(falha.status).toBe(500);
    expect(JSON.stringify(falha.body)).not.toContain('detalhe interno');
  });
});

it('usa a mesma consulta de alertas visíveis com filtros e contagem', async () => {
  const registros = [{ tipo_alerta: 'VALIDADE', lote: { id_lote: 7, codigo_lote: '07' } }];
  const query = {
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    then: (resolver) => Promise.resolve({ data: registros, count: 1 }).then(resolver),
  };
  supabase.rpc.mockReturnValueOnce(query);
  expect(await listarAlertas({ tipo_alerta: 'VALIDADE', id_lote: 7 })).toEqual({ registros, total: 1 });
  expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith('alertas_visiveis_estoque', {}, { get: true, count: 'exact' });
  expect(query.eq.mock.calls).toEqual([['tipo_alerta', 'VALIDADE'], ['id_lote', 7]]);
});
