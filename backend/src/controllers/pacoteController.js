import { listarPacotes, criarPacote, atualizarPacoteStatus, deletarPacote } from '../models/estoqueModel.js';

export const listar = async (req, res) => {
  try {
    const { id_lote } = req.query;
    const data = await listarPacotes({ id_lote });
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
