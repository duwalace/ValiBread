import { listarEtiquetas, atualizarStatusEtiqueta } from '../models/rfidModel.js';
import supabase from '../config/supabase.js';
import { criarDispositivoService, obterStatusErroRfid } from '../services/dispositivoService.js';
import { inteiroPositivo, salvarOperacaoRfid } from '../services/cadastroRfidService.js';

const dispositivoService = criarDispositivoService(supabase);

export const listar = async (req, res) => {
  try {
    const { status, epc } = req.query;
    const data = await listarEtiquetas({ status, epc });
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ erro: error.message });
  }
};

export const associar = async (req, res) => {
  const { epc, id_pacote } = req.body ?? {};
  if (typeof epc !== 'string' || !epc.trim() || !inteiroPositivo(Number(id_pacote))) {
    return res.status(400).json({ erro: 'Informe EPC e pacote válidos.' });
  }
  return salvarOperacaoRfid(req, res, 'ASSOCIACAO', { p_epc: epc, p_pacote: Number(id_pacote) });
};

export const atualizarStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!status) return res.status(400).json({ erro: 'Campo status é obrigatório.' });
    const data = await atualizarStatusEtiqueta(req.params.id, status);
    return res.status(200).json(data);
  } catch (error) {
    return res.status(400).json({ erro: error.message });
  }
};

// A exclusão pelo site usa a função administrativa que exige uma etiqueta inativa ou extraviada.
export const excluirEtiqueta = async (req, res) => {
  try {
    const { epc } = req.body ?? {};
    if (typeof epc !== 'string' || !epc.trim()) {
      return res.status(400).json({ erro: 'Campo epc é obrigatório.' });
    }

    const resultado = await dispositivoService.excluir(epc.trim().toUpperCase());
    return res.status(200).json({
      mensagem: 'Etiqueta excluída com sucesso.',
      ...resultado,
    });
  } catch (error) {
    console.error('[etiquetaController.excluirEtiqueta]', error.message);
    return res.status(obterStatusErroRfid(error)).json({ erro: error.message });
  }
};
