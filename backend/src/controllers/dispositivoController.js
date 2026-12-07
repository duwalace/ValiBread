/**
 * Endpoints do leitor RFID físico (ESP32).
 * As operações compostas são executadas por funções transacionais no PostgreSQL.
 * Toda operação de estoque exige uma associação vigente entre o leitor e um funcionário.
 */
import supabase from '../config/supabase.js';
import {
  contextoRequisicao,
  criarDispositivoService,
  obterCodigoErroRfid,
  obterStatusErroRfid,
} from '../services/dispositivoService.js';
import { idRfidValido, notificarLeituraRfid } from '../services/acessoRfid.js';

const dispositivoService = criarDispositivoService(supabase);

// Mesma regra do banco (rfid_normalizar_epc): sem espaços, ':' ou '-', em maiúsculas.
const normalizarEpc = (epc) => String(epc ?? '').replace(/[\s:-]/g, '').toUpperCase();
const diaBrasilia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
// O banco devolve as datas com fuso. Um valor antigo sem fuso está em UTC.
const lerInstante = (valor) => new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(valor) ? valor : `${valor}Z`);
const lerEpc = (valor) => {
  if (typeof valor !== 'string') return null;
  const epc = normalizarEpc(valor);
  return /^(?:[0-9A-F]{2}){4,32}$/.test(epc) ? epc : null;
};
const OPERACOES_CONSULTA = ['leitura', 'saida', 'exclusao'];
const EM_ARMAZENAMENTO = ['EM_ESTOQUE', 'SEPARADO'];
const PERFIS_EXCLUSAO = ['Administrador', 'Gerente'];

/** Recusa padronizada: o firmware lê `codigo`; a auditoria recebe o motivo. */
const recusar = (res, status, codigo, erro, detalhes = {}) => {
  res.locals.auditoria = { ...res.locals.auditoria, ...detalhes, resultado: 'RECUSADA', motivo: codigo };
  return res.status(status).json({ erro, codigo });
};

const registrarContextoUso = (res, uso) => {
  if (!uso) return;
  res.locals.auditoria = {
    ...res.locals.auditoria,
    id_usuario: uso.id_usuario, id_uso_leitor: uso.id_uso, operador: uso.operador, setor: uso.setor,
  };
};

export const cadastrar = async (req, res) => {
  try {
    const { epc, produto, quantidade, setor, lote } = req.body ?? {};

    if (
      typeof epc !== 'string' || !epc.trim() ||
      typeof produto !== 'string' || !produto.trim() ||
      !Number.isInteger(Number(quantidade)) || Number(quantidade) < 1 ||
      typeof setor !== 'string' || !setor.trim() ||
      !/^\d{1,2}$/.test(String(lote ?? '').trim())
    ) {
      return res.status(400).json({
        erro: 'Informe EPC, produto, quantidade inteira positiva, setor e lote de 1 ou 2 dígitos.',
      });
    }

    const resultado = await dispositivoService.cadastrar({
      epc: normalizarEpc(epc),
      produto: produto.trim(),
      quantidade: Number(quantidade),
      setor: setor.trim(),
      lote: String(lote).trim(),
    });

    return res.status(201).json({
      mensagem: 'Cadastro realizado com sucesso.',
      ...resultado,
    });
  } catch (error) {
    console.error('[dispositivoController.cadastrar]', error.message);
    return res.status(obterStatusErroRfid(error)).json({ erro: error.message });
  }
};

/**
 * POST /api/rfid/dispositivo/consultar
 * Body: { epc, operacao?: 'leitura' | 'saida' | 'exclusao' } — `exclusao: true` continua aceito.
 * Para saída e exclusão, valida a associação vigente antes de o LCD pedir confirmação.
 */
export const consultar = async (req, res) => {
  try {
    const epc = lerEpc(req.body?.epc);
    const operacao = req.body?.operacao ?? (req.body?.exclusao === true ? 'exclusao' : 'leitura');
    if (!epc || !OPERACOES_CONSULTA.includes(operacao)) {
      return res.status(400).json({ erro: 'Informe um EPC ou UID hexadecimal válido e a operação.' });
    }
    res.locals.auditoria = { epc, operacao };

    const etiqueta = await dispositivoService.consultar(epc);
    const pacote = etiqueta?.pacote;
    // A etiqueta lida em qualquer modo também aparece na Leitura Avulsa de quem está com o leitor.
    await notificarLeituraRfid(req.leitorRfid.id, {
      epc, id_leitura: 0, data_hora: new Date().toISOString(), rssi: null,
      ja_cadastrado: !!pacote, pacote: pacote ? { id_pacote: pacote.id_pacote, status: pacote.status } : null, origem: operacao,
    });
    if (!pacote) {
      // A etiqueta pode estar na fila do painel: o cadastro a reconhece, então a consulta também.
      if (await dispositivoService.buscarEnvioPendente(epc)) {
        return recusar(res, 404, 'TAG_EM_ESPERA', 'Esta etiqueta está aguardando confirmação no painel RFID.');
      }
      return recusar(res, 404, 'TAG_SEM_VINCULO', 'Registro não encontrado.');
    }
    res.locals.auditoria = {
      ...res.locals.auditoria, id_pacote: pacote.id_pacote, id_rfid: etiqueta.id_rfid,
      produto: pacote.lote?.produto?.nome ?? null,
    };

    const uso = await dispositivoService.buscarUsoAtivo(req.leitorRfid.id);
    registrarContextoUso(res, uso);
    // Pacote excluído saiu do estoque: nenhum modo do leitor o apresenta como produto.
    if (operacao === 'leitura' && pacote.status === 'EXCLUIDO') {
      return recusar(res, 409, 'JA_EXCLUIDO', 'Este pacote foi excluído.');
    }
    if (operacao !== 'leitura') {
      if (!uso) {
        return recusar(res, 403, 'SEM_ASSOCIACAO', 'Associe este leitor a um funcionário na página Leitores RFID.');
      }
      if (!uso.funcionario_ativo) {
        return recusar(res, 403, 'FUNCIONARIO_INATIVO', 'O funcionário associado ao leitor está inativo.');
      }
      if (operacao === 'exclusao') {
        if (!(await dispositivoService.buscarPermissaoExclusao(req.leitorRfid.id))) {
          return recusar(res, 403, 'EXCLUSAO_NAO_PERMITIDA', 'Este leitor não tem autorização para exclusões.');
        }
        if (!PERFIS_EXCLUSAO.includes(uso.perfil)) {
          return recusar(res, 403, 'SEM_PERMISSAO', 'O funcionário associado não tem permissão para excluir.');
        }
      }
      if (pacote.status === 'EXCLUIDO') {
        return recusar(res, 409, 'JA_EXCLUIDO', 'Este pacote já foi excluído.');
      }
      if (!EM_ARMAZENAMENTO.includes(pacote.status)) {
        return recusar(res, 409, 'FORA_DO_ESTOQUE', 'O pacote não está em estoque.');
      }
    }

    const primeiraEntrada = pacote.movimentacao_estoque?.[0]?.data_hora;
    return res.status(200).json({
      epc: etiqueta.epc,
      id_rfid: etiqueta.id_rfid,
      id_pacote: pacote.id_pacote,
      produto: pacote.lote?.produto?.nome ?? null,
      quantidade: pacote.quantidade,
      setor: pacote.setor ?? pacote.local_armazenamento?.localizacao ?? null,
      lote: pacote.lote_fabricacao?.trim() || pacote.local_armazenamento?.codigo || pacote.lote?.codigo_lote || null,
      data_entrada: primeiraEntrada ? diaBrasilia.format(lerInstante(primeiraEntrada)) : null,
      data_validade: pacote.lote?.data_validade ?? null,
      situacao: pacote.status,
      ...(uso && operacao !== 'leitura' ? { id_uso: uso.id_uso, operador: uso.operador, setor_uso: uso.setor } : {}),
    });
  } catch (error) {
    console.error('[RFID] Falha na consulta pelo leitor:', error.code ?? 'indisponível');
    return res.status(500).json({ erro: 'Não foi possível consultar o registro RFID.' });
  }
};

const confirmarOperacao = (operacao) => async (req, res) => {
  const { epc: valorEpc, id_rfid, id_pacote, id_uso, confirmado } = req.body ?? {};
  const epc = lerEpc(valorEpc);
  if (!epc || !idRfidValido(id_rfid) || !idRfidValido(id_pacote) || confirmado !== true) {
    return res.status(400).json({ erro: 'Informe o registro consultado e confirme a operação.' });
  }
  if (!idRfidValido(id_uso)) {
    return res.status(400).json({
      erro: 'Consulte a etiqueta com o leitor associado antes de confirmar.', codigo: 'SEM_ASSOCIACAO',
    });
  }
  res.locals.auditoria = {
    epc, id_rfid: Number(id_rfid), id_pacote: Number(id_pacote), id_uso_leitor: Number(id_uso), operacao,
  };
  try {
    const selecao = { epc, idRfid: Number(id_rfid), idPacote: Number(id_pacote), idUso: Number(id_uso) };
    const resultado = operacao === 'exclusao'
      ? await dispositivoService.excluirPacote(selecao, req.leitorRfid, contextoRequisicao(req))
      : await dispositivoService.registrarSaida(selecao, req.leitorRfid);
    res.locals.auditoria = {
      ...res.locals.auditoria, operador: resultado?.operador, setor: resultado?.setor,
      produto: resultado?.produto, repetida: resultado?.repetida === true, resultado: 'CONCLUIDA',
    };
    return res.status(200).json(resultado);
  } catch (error) {
    const status = obterStatusErroRfid(error);
    if (status === 500) {
      console.error('[RFID] Falha na operação pelo leitor:', error.code ?? 'indisponível');
      res.locals.auditoria = { ...res.locals.auditoria, resultado: 'FALHA' };
      return res.status(status).json({ erro: 'Não foi possível concluir a operação RFID.' });
    }
    return recusar(res, status, obterCodigoErroRfid(error) ?? 'RECUSADA', error.message);
  }
};

export const registrarSaida = confirmarOperacao('saida');
export const excluirPacote = confirmarOperacao('exclusao');
/** @deprecated Mantido para compatibilidade de importação: a exclusão agora é lógica. */
export const excluirVinculo = excluirPacote;
