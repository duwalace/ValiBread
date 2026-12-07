import supabase from '../config/supabase.js';
import { listarPacotes, criarPacote, atualizarPacoteStatus, deletarPacote } from '../models/estoqueModel.js';
import { contextoRequisicao } from '../services/dispositivoService.js';

const PERFIS_EXCLUIDOS = ['Administrador', 'Gerente'];

export const listar = async (req, res) => {
  try {
    const { id_lote, status } = req.query;
    if (status !== undefined && status !== 'EXCLUIDO') {
      return res.status(400).json({ erro: 'Filtro de status inválido.' });
    }
    if (status === 'EXCLUIDO' && !PERFIS_EXCLUIDOS.includes(req.usuario?.nome_perfil)) {
      return res.status(403).json({ erro: 'Somente a gestão consulta pacotes excluídos.' });
    }
    const data = await listarPacotes({ id_lote, status });
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ erro: error.message });
  }
};

export const criar = async (req, res) => {
  try {
    const { id_lote } = req.body;
    if (!id_lote) return res.status(400).json({ erro: 'id_lote é obrigatório.' });
    const data = await criarPacote({ id_lote: Number(id_lote) });
    return res.status(201).json(data);
  } catch (error) {
    return res.status(400).json({ erro: error.message });
  }
};

export const atualizarStatus = async (req, res) => {
  try {
    const { status, justificativa } = req.body ?? {};
    if (!status) return res.status(400).json({ erro: 'Campo status é obrigatório.' });

    const id_pacote = Number(req.params.id);
    if (!Number.isInteger(id_pacote) || id_pacote < 1) {
      return res.status(400).json({ erro: 'Identificador de pacote inválido.' });
    }

    // A alteração de status e o registro da movimentação acontecem
    // juntos no PostgreSQL, sem risco de salvar apenas uma das operações.
    const id_usuario = req.usuario?.id_usuario ?? null;
    if (status === 'EM_ESTOQUE') {
      const motivo = typeof justificativa === 'string' ? justificativa.trim() : '';
      if ([...motivo].length < 8 || [...motivo].length > 500) {
        return res.status(400).json({ erro: 'Informe uma justificativa entre 8 e 500 caracteres.' });
      }
      const pacote = await atualizarPacoteStatus(id_pacote, status, id_usuario, motivo);
      return res.status(200).json(pacote);
    }
    const pacoteAtualizado = await atualizarPacoteStatus(id_pacote, status, id_usuario);

    return res.status(200).json(pacoteAtualizado);
  } catch (error) {
    if (error.code === 'PGRST202' && req.body?.status === 'EM_ESTOQUE') {
      return res.status(503).json({ erro: 'O retorno ao estoque aguarda a migração de auditoria no banco.' });
    }
    const statusHttp = error.code === 'P0002' ? 404
      : error.code === '42501' ? 403
      : error.code === '22023' ? 400
      : error.code === '55000' ? 409
      : 500;
    if (statusHttp === 500) {
      console.error('[pacoteController.atualizarStatus]', error.message);
    }
    return res.status(statusHttp).json({
      erro: statusHttp === 500 ? 'Não foi possível atualizar o pacote. Tente novamente.' : error.message,
    });
  }
};

export const deletar = async (req, res) => {
  try {
    await deletarPacote(req.params.id);
    return res.status(204).send();
  } catch (error) {
    const statusHttp = error.code === 'P0002' ? 404
      : error.code === '55000' ? 409
      : error.code === '22023' ? 400
      : 500;
    if (statusHttp === 500) {
      console.error('[pacoteController.deletar]', error.message);
    }
    return res.status(statusHttp).json({
      erro: statusHttp === 500 ? 'Não foi possível excluir o pacote. Tente novamente.' : error.message,
    });
  }
};

const lerMotivo = (req) => typeof req.body?.motivo === 'string' ? req.body.motivo.trim() : '';
const statusDoErro = (error) => ({ P0002: 404, 42501: 403, 22023: 400, 55000: 409 })[error?.code] ?? 500;

/**
 * Exclusão lógica (PATCH /api/pacote/:id/excluir) e restauração (PATCH /api/pacote/:id/restaurar).
 * O banco valida perfil, situação do pacote e grava histórico e auditoria na mesma transação.
 */
const operarExclusao = (funcao, verbo) => async (req, res) => {
  const idPacote = Number(req.params.id);
  const motivo = lerMotivo(req);
  if (!Number.isInteger(idPacote) || idPacote < 1 || idPacote > 2147483647) {
    return res.status(400).json({ erro: 'Identificador de pacote inválido.' });
  }
  if ([...motivo].length < 8 || [...motivo].length > 500) {
    return res.status(400).json({ erro: `Informe o motivo da ${verbo} (8 a 500 caracteres).` });
  }
  const { data, error } = await supabase.rpc(funcao, {
    p_id_pacote: idPacote, p_usuario: req.usuario.id_usuario, p_motivo: motivo, p_contexto: contextoRequisicao(req),
  });
  if (error) {
    const status = statusDoErro(error);
    if (status === 500) console.error(`[pacoteController.${funcao}]`, error.code ?? error.message);
    return res.status(status).json({ erro: status === 500 ? `Não foi possível concluir a ${verbo}.` : error.message });
  }
  return res.status(200).json(data);
};

export const excluirLogico = operarExclusao('pacote_excluir_logico', 'exclusão');
export const restaurar = operarExclusao('pacote_restaurar_excluido', 'restauração');

const inteiroEntre = (valor, min, max) => Number.isInteger(valor) && valor >= min && valor <= max;
const diaIso = (valor) => valor == null || valor === '' ||
  (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(`${valor}T00:00:00Z`)));

/**
 * POST /api/pacote/manual — "Novo lote de produto" da tela de Estoque.
 * Cria lote e pacote e grava a Entrada e o CADASTRO no histórico na mesma
 * transação (função estoque_cadastrar_manual), igual ao cadastro pelo leitor.
 */
export const criarManual = async (req, res) => {
  const { id_produto, codigo_lote, quantidade, id_local, data_fabricacao, data_validade } = req.body ?? {};
  const codigo = typeof codigo_lote === 'string' ? codigo_lote.trim() : '';
  if (!inteiroEntre(id_produto, 1, 2147483647) || !inteiroEntre(id_local, 1, 2147483647) ||
      !inteiroEntre(quantidade, 1, 999) || !codigo || codigo.length > 80 ||
      !diaIso(data_fabricacao) || !diaIso(data_validade)) {
    return res.status(400).json({ erro: 'Informe produto, código do lote, quantidade (1 a 999) e local.' });
  }
  const { data, error } = await supabase.rpc('estoque_cadastrar_manual', {
    p_usuario: req.usuario.id_usuario,
    p_produto: id_produto,
    p_codigo_lote: codigo,
    p_quantidade: quantidade,
    p_local: id_local,
    p_fabricacao: data_fabricacao || null,
    p_validade: data_validade || null,
  });
  if (error) {
    const status = statusDoErro(error);
    if (status === 500) console.error('[pacoteController.criarManual]', error.code ?? error.message);
    return res.status(status).json({ erro: status === 500 ? 'Não foi possível cadastrar o lote.' : error.message });
  }
  return res.status(201).json(data);
};
