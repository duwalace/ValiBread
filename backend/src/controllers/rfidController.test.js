import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../models/rfidModel.js', () => ({
  listarLeiturasRaw: vi.fn(),
  buscarLeitorPorId: vi.fn(),
  listarLeitoresDisponiveis: vi.fn(),
  inserirLeituraRaw: vi.fn(),
  buscarEtiquetaPorEpc: vi.fn(),
  associarEtiqueta: vi.fn(),
  registrarSinalLeitor: vi.fn(),
  buscarIdUsoAtivo: vi.fn(),
}));

vi.mock('../models/estoqueModel.js', () => ({
  criarPacote: vi.fn(),
}));

vi.mock('../config/supabase.js', () => ({
  default: { rpc: vi.fn() },
}));

const { emitir } = vi.hoisted(() => ({ emitir: vi.fn() }));
vi.mock('../server.js', () => ({
  io: { to: vi.fn(() => ({ emit: emitir })), emit: vi.fn() },
}));

import {
  buscarLeitorPorId,
  buscarIdUsoAtivo,
  inserirLeituraRaw,
  buscarEtiquetaPorEpc,
  registrarSinalLeitor,
} from '../models/rfidModel.js';
import { io } from '../server.js';
import { cadastrarEtiqueta, consultarEpcAvulso, scanRfid } from './rfidController.js';
import supabase from '../config/supabase.js';

const criarResposta = () => ({
  status: vi.fn().mockReturnThis(),
  json: vi.fn().mockReturnThis(),
});

describe('cadastro RFID pelo operador', () => {
  const campos = {
    epc: 'A1B2C3D4', id_produto: 2, id_local: 3, quantidade: 4,
    data_validade: '2028-02-29',
  };

  beforeEach(() => vi.resetAllMocks());

  it('usa a sessão e envia todos os dados em uma única chamada ao banco', async () => {
    const salvo = { pacote: { id_pacote: 5 }, etiqueta: { epc: campos.epc } };
    supabase.rpc.mockResolvedValue({ data: salvo });
    const res = criarResposta();
    await cadastrarEtiqueta({ body: { ...campos, id_usuario: 99 }, usuario: { id_usuario: 1 } }, res);
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith('rfid_cadastrar_com_validade', {
      p_usuario: 1, p_epc: campos.epc, p_produto: 2,
      p_local: 3, p_quantidade: 4, p_fabricacao: null, p_validade: '2028-02-29',
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(salvo);
  });

  it.each([{ quantidade: 0 }, { quantidade: 1.5 }, { data_validade: '2027-02-29' }])(
    'rejeita valores inválidos antes de escrever: %j',
    async (valores) => {
      const res = criarResposta();
      await cadastrarEtiqueta({ body: { ...campos, ...valores }, usuario: { id_usuario: 1 } }, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(supabase.rpc).not.toHaveBeenCalled();
    },
  );

  it('devolve conflito quando a restrição de etiqueta impede o cadastro', async () => {
    supabase.rpc.mockResolvedValue({ error: { code: '23505' } });
    const res = criarResposta();
    await cadastrarEtiqueta({ body: campos, usuario: { id_usuario: 1 } }, res);
    expect(res.status).toHaveBeenCalledWith(409);
  });
});

describe('scanRfid — recebimento de leitura do ESP32', () => {
  const leitorRfid = { id: 1 };
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejeita EPC fora do formato hexadecimal sem consultar o banco', async () => {
    const res = criarResposta();

    await scanRfid({ body: { epc: 'TAG-INVALIDA' }, leitorRfid }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(buscarLeitorPorId).not.toHaveBeenCalled();
    expect(inserirLeituraRaw).not.toHaveBeenCalled();
  });

  it('normaliza o UID, grava a leitura e transmite o evento para a interface', async () => {
    const res = criarResposta();
    const leituraRaw = {
      id_leitura: 321,
      data_hora: '2026-11-30T12:00:00.000Z',
    };

    inserirLeituraRaw.mockResolvedValue(leituraRaw);
    buscarEtiquetaPorEpc.mockResolvedValue(null);
    buscarIdUsoAtivo.mockResolvedValue(14);

    await scanRfid({
      body: { epc: 'a1 b2 c3 d4', rssi: null }, leitorRfid,
    }, res);

    const payloadEsperado = {
      epc: 'A1B2C3D4',
      id_leitura: 321,
      data_hora: leituraRaw.data_hora,
      id_leitor: 1,
      rssi: null,
      ja_cadastrado: false,
      pacote: null,
    };

    // A leitura bruta aponta a associação vigente do leitor, sem movimentar o estoque.
    expect(inserirLeituraRaw).toHaveBeenCalledWith('A1B2C3D4', 1, null, 14);
    expect(buscarEtiquetaPorEpc).toHaveBeenCalledWith('A1B2C3D4');
    expect(registrarSinalLeitor).toHaveBeenCalledWith(1);
    expect(io.to).toHaveBeenCalledExactlyOnceWith('rfid:painel');
    expect(emitir).toHaveBeenCalledWith('rfid:scan', payloadEsperado);
    expect(io.emit).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      mensagem: 'Leitura recebida.',
      id_leitura: 321,
    });
  });

});

describe('consulta manual da etiqueta avulsa', () => {
  beforeEach(() => vi.resetAllMocks());

  it('identifica um código já cadastrado sem gravar leitura ou emitir um evento', async () => {
    const res = criarResposta();
    const pacote = { id_pacote: 5 };
    buscarEtiquetaPorEpc.mockResolvedValueOnce({ pacote });
    await consultarEpcAvulso({ query: { epc: '04 a1 f0 0b' } }, res);
    expect(res.json).toHaveBeenCalledWith({ epc: '04A1F00B', ja_cadastrado: true, pacote });
    expect(inserirLeituraRaw).not.toHaveBeenCalled();
    expect(io.emit).not.toHaveBeenCalled();
  });

  it('rejeita códigos fora do formato do leitor', async () => {
    const res = criarResposta();
    await consultarEpcAvulso({ query: { epc: 'sem UID' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(buscarEtiquetaPorEpc).not.toHaveBeenCalled();
  });
});
