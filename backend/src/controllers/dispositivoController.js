/**
 * Endpoints do leitor RFID físico (ESP32).
 * As operações compostas são executadas por funções transacionais no PostgreSQL.
 */
import supabase from '../config/supabase.js';
import {
  criarDispositivoService,
  obterStatusErroRfid,
} from '../services/dispositivoService.js';

const dispositivoService = criarDispositivoService(supabase);

const normalizarEpc = (epc) => String(epc ?? '').trim().toUpperCase();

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

export const consultar = async (req, res) => {
  try {
    const { epc } = req.body ?? {};
    if (typeof epc !== 'string' || !epc.trim()) {
      return res.status(400).json({ erro: 'Campo epc é obrigatório.' });
    }

    const epcNorm = normalizarEpc(epc);
    const etiqueta = await dispositivoService.consultar(epcNorm);

    if (!etiqueta) {
      return res.status(404).json({ erro: 'Registro não encontrado.' });
    }

    const pacote = etiqueta.pacote;
    const lote = pacote?.lote;
    const produto = lote?.produto;

    return res.status(200).json({
      epc: epcNorm,
      produto: produto?.nome ?? 'N/D',
      quantidade: pacote?.quantidade ?? 0,
      setor: pacote?.local_armazenamento?.localizacao ?? pacote?.setor ?? 'N/D',
      lote: pacote?.local_armazenamento?.codigo ?? lote?.codigo_lote ?? 'N/D',
      situacao: pacote?.status ?? 'N/D',
    });
  } catch (error) {
    console.error('[dispositivoController.consultar]', error.message);
    return res.status(500).json({ erro: error.message });
  }
};

export const registrarSaida = async (req, res) => {
  try {
    const { epc } = req.body ?? {};
    if (typeof epc !== 'string' || !epc.trim()) {
      return res.status(400).json({ erro: 'Campo epc é obrigatório.' });
    }

    const resultado = await dispositivoService.registrarSaida(normalizarEpc(epc));
    return res.status(200).json({
      mensagem: 'Saída registrada com sucesso.',
      ...resultado,
    });
  } catch (error) {
    console.error('[dispositivoController.registrarSaida]', error.message);
    return res.status(obterStatusErroRfid(error)).json({ erro: error.message });
  }
};
