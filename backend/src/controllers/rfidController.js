import { processarLeituraRaw } from '../services/rfidService.js';
import {
  listarLeiturasRaw,
  inserirLeituraRaw,
  buscarEtiquetaPorEpc,
  registrarSinalLeitor,
  listarLeitoresDisponiveis,
  buscarIdUsoAtivo,
  buscarSituacaoEtiqueta,
} from '../models/rfidModel.js';
import supabase from '../config/supabase.js';
import { inteiroPositivo, salvarOperacaoRfid, validadeIso } from '../services/cadastroRfidService.js';
import { leitorComSinalRecente, LIMITE_SINAL_LEITOR_SEGUNDOS } from '../services/sinalLeitorService.js';
import { idRfidValido, notificarLeituraRfid } from '../services/acessoRfid.js';

const normalizarEpcAvulso = (epc) => typeof epc === 'string'
  ? epc.trim().replace(/\s+/g, '').toUpperCase()
  : '';
const epcAvulsoValido = (epc) => /^(?:[0-9A-F]{2}){4,32}$/.test(epc);

/**
 * POST /api/rfid/leitura
 * Endpoint chamado pelo hardware (ESP32/leitor RFID) para movimentações de pacotes já cadastrados.
 * Identidade do leitor verificada antes de processar a leitura.
 * Body: { epc: string, id_leitor: number, rssi?: number }
 */
export const registrarLeituraEsp32 = async (req, res) => {
  try {
    const { epc, rssi } = req.body ?? {};
    if (typeof epc !== 'string' || epc.trim() === '') {
      return res.status(400).json({ erro: 'O campo epc deve ser uma string EPC RFID válida.' });
    }

    const resultado = await processarLeituraRaw(epc.trim().toUpperCase(), req.leitorRfid, rssi ?? null);

    return res.status(200).json({
      mensagem: 'Leitura processada com sucesso.',
      ...resultado,
    });
  } catch (error) {
    console.error('Erro ao processar leitura RFID:', error);
    return res.status(500).json({ erro: error.message });
  }
};


/**
 * GET /api/rfid/historico
 * Lista leituras brutas com filtros opcionais.
 * Query params: epc, id_leitor, dataInicio, dataFim, limite
 */
export const listarHistoricoLeituras = async (req, res) => {
  try {
    const { epc, id_leitor, dataInicio, dataFim, limite } = req.query;
    const data = await listarLeiturasRaw({ epc, id_leitor, dataInicio, dataFim, limite });
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ erro: error.message });
  }
};


export const registrarHeartbeatLeitor = async (req, res) => {
  try {
    const atualizado = await registrarSinalLeitor(req.leitorRfid.id);
    return res.status(200).json({
      mensagem: 'Heartbeat recebido.',
      id_leitor: atualizado.id_leitor,
      ultimo_sinal_em: atualizado.ultimo_sinal_em,
    });
  } catch (error) {
    console.error('Erro ao registrar heartbeat RFID:', error);
    return res.status(500).json({ erro: 'Não foi possível registrar a comunicação do leitor.' });
  }
};

const statusDoLeitor = (leitor) => ({
  id_leitor: leitor.id_leitor,
  codigo_equipamento: leitor.codigo_equipamento,
  localizacao: leitor.localizacao,
  status_cadastro: leitor.status,
  online: leitor.status === 'ATIVO' && leitorComSinalRecente(leitor.ultimo_sinal_em),
  ultimo_sinal_em: leitor.ultimo_sinal_em ?? null,
  limite_offline_segundos: LIMITE_SINAL_LEITOR_SEGUNDOS,
});

export const consultarLeitoresDisponiveis = async (_req, res) => {
  try {
    const leitores = await listarLeitoresDisponiveis();
    return res.json(leitores.map(statusDoLeitor));
  } catch (error) {
    console.error('[RFID] Falha ao consultar leitores:', error.code);
    return res.status(503).json({ erro: 'Não foi possível consultar os leitores.' });
  }
};

export const consultarStatusLeitor = async (req, res) => {
  try {
    if (!idRfidValido(req.params.id)) {
      return res.status(400).json({ erro: 'ID do leitor inválido.' });
    }
    const [leitor] = await listarLeitoresDisponiveis(Number(req.params.id));
    if (!leitor) return res.status(404).json({ erro: 'Leitor RFID não encontrado.' });
    return res.json(statusDoLeitor(leitor));
  } catch (error) {
    console.error('Erro ao consultar status do leitor RFID:', error);
    return res.status(500).json({ erro: 'Não foi possível consultar o status do leitor.' });
  }
};

// Captura para cadastro, sem movimentar o estoque.
export const scanRfid = async (req, res) => {
  try {
    const epcRecebido = req.body?.epc;
    const { id: idLeitor } = req.leitorRfid;
    const rssiRecebido = req.body?.rssi ?? null;

    // O RC522 fornece UID ISO14443A em bytes; mantemos o campo legado "epc"
    // no contrato da API, sempre em hexadecimal, sem espaços e em maiúsculas.
    const epcNormalizado = normalizarEpcAvulso(epcRecebido);
    if (!epcAvulsoValido(epcNormalizado)) {
      return res.status(400).json({
        erro: 'Identificador RFID inválido. Envie de 4 a 32 bytes em hexadecimal (pares de caracteres).',
      });
    }

    const rssi = rssiRecebido === null ? null : Number(rssiRecebido);
    if (rssi !== null && (!Number.isFinite(rssi) || rssi < -127 || rssi > 0)) {
      return res.status(400).json({ erro: 'rssi deve ser null ou um número entre -127 e 0.' });
    }

    let idUso = null;
    try {
      idUso = await buscarIdUsoAtivo(idLeitor);
    } catch (error) {
      console.warn('[scanRfid] Associação do leitor indisponível:', error.code ?? error.message);
    }
    const leituraRaw = await inserirLeituraRaw(epcNormalizado, idLeitor, rssi, idUso);
    const etiquetaExistente = await buscarEtiquetaPorEpc(epcNormalizado);

    const payload = {
      epc: epcNormalizado,
      id_leitura: leituraRaw.id_leitura,
      data_hora: leituraRaw.data_hora,
      id_leitor: idLeitor,
      rssi,
      ja_cadastrado: !!etiquetaExistente,
      pacote: etiquetaExistente ? etiquetaExistente.pacote : null,
    };

    try {
      await registrarSinalLeitor(idLeitor);
    } catch (error) {
      console.warn('[scanRfid] Não foi possível atualizar o sinal do leitor:', error.message);
    }

    await notificarLeituraRfid(idLeitor, { ...payload, origem: 'menu' });

    return res.status(200).json({
      mensagem: 'Leitura recebida.',
      id_leitura: leituraRaw.id_leitura,
    });
  } catch (error) {
    console.error('Erro no scan RFID:', error);
    return res.status(500).json({ erro: 'Não foi possível registrar a leitura.' });
  }
};

export const consultarEpcAvulso = async (req, res) => {
  const epc = normalizarEpcAvulso(req.query.epc);
  if (!epcAvulsoValido(epc)) {
    return res.status(400).json({ erro: 'Informe um EPC ou UID hexadecimal de 4 a 32 bytes.' });
  }
  try {
    const { etiqueta, emUso, envio } = await buscarSituacaoEtiqueta(epc);
    return res.json({
      epc,
      ja_cadastrado: !!etiqueta,
      // Etiqueta sem produto no estoque (nova, expedida ou excluída) pode receber um produto novo.
      pode_cadastrar: !emUso && !envio,
      etiqueta: etiqueta ? { id_rfid: etiqueta.id_rfid, status: etiqueta.status } : null,
      pacote: etiqueta?.pacote ?? null,
      envio_pendente: !emUso && envio ? {
        id: envio.id, id_leitor: envio.id_leitor, quantidade: envio.quantidade,
        recebido_em: envio.recebido_em, produto: envio.produto?.nome ?? null,
      } : null,
    });
  } catch (error) {
    console.error('[Consulta EPC avulso]', error.message);
    return res.status(500).json({ erro: 'Não foi possível consultar esta etiqueta.' });
  }
};

export const cadastrarEtiqueta = async (req, res) => {
  const { epc, id_produto, id_local, quantidade, data_validade, data_fabricacao } = req.body ?? {};
  if (typeof epc !== 'string' || !epc.trim() ||
      ![id_produto, id_local, quantidade].every(inteiroPositivo) ||
      !validadeIso(data_fabricacao ?? data_validade) || (data_validade != null && !validadeIso(data_validade))) {
    return res.status(400).json({ erro: 'Informe EPC, produto, local, quantidade positiva e a data de fabricação ou validade.' });
  }
  return salvarOperacaoRfid(req, res, 'CADASTRO', {
    p_epc: epc, p_produto: id_produto, p_local: id_local,
    p_quantidade: quantidade, p_fabricacao: data_fabricacao ?? null, p_validade: data_validade ?? null,
  });
};

const EM_ARMAZENAMENTO = ['EM_ESTOQUE', 'SEPARADO'];

/**
 * POST /api/rfid/saida  { epc, id_pacote, id_leitura? }
 * Saída pela Leitura Avulsa do site, para Administrador, Gerente e Operador.
 * A etiqueta precisa estar ativa e ligada ao pacote; o banco faz a troca de status
 * e grava a movimentação na mesma transação, em nome de quem está logado.
 */
export const registrarSaidaPeloSite = async (req, res) => {
  const epc = normalizarEpcAvulso(req.body?.epc);
  const idPacote = req.body?.id_pacote;
  const idLeitura = req.body?.id_leitura;
  if (!epcAvulsoValido(epc) || !idRfidValido(idPacote) || (idLeitura != null && idLeitura !== 0 && !idRfidValido(idLeitura))) {
    return res.status(400).json({ erro: 'Informe a etiqueta e o pacote da leitura.' });
  }
  res.locals.auditoria = { operacao: 'saida_site', epc, id_pacote: Number(idPacote) };
  try {
    const { etiqueta } = await buscarSituacaoEtiqueta(epc);
    if (!etiqueta || etiqueta.pacote?.id_pacote !== Number(idPacote)) {
      return res.status(409).json({ erro: 'A etiqueta não pertence mais a esse pacote. Leia a etiqueta de novo.' });
    }
    if (etiqueta.status !== 'ATIVO') {
      return res.status(409).json({ erro: 'A etiqueta está inativa ou extraviada.' });
    }
    if (!EM_ARMAZENAMENTO.includes(etiqueta.pacote.status)) {
      return res.status(409).json({ erro: 'O pacote não está em estoque.' });
    }
    res.locals.auditoria.produto = etiqueta.pacote.lote?.produto?.nome ?? null;
    const { data, error } = await supabase.rpc('pacote_atualizar_status', {
      p_id_pacote: Number(idPacote), p_novo_status: 'EXPEDIDO', p_id_usuario: req.usuario.id_usuario,
    });
    if (error) {
      if (['22023', '55000'].includes(error.code)) return res.status(409).json({ erro: 'O pacote não está mais em estoque.' });
      if (error.code === 'P0002') return res.status(404).json({ erro: 'Pacote não encontrado.' });
      throw error;
    }
    res.locals.auditoria.resultado = 'CONCLUIDA';
    return res.json({ sucesso: true, epc, id_pacote: Number(idPacote), situacao: 'EXPEDIDO', ...data });
  } catch (error) {
    console.error('[Saída pelo site]', error.code ?? error.message);
    return res.status(500).json({ erro: 'Não foi possível registrar a saída.' });
  }
};
