import { obterDadosDashboard } from '../services/dashboardService.js';
import { validadeIso } from '../services/cadastroRfidService.js';

export const getDashboard = async (req, res) => {
  try {
    // Extrai possíveis filtros da query string
    const { 
      categoria, 
      lote, 
      dataFabricacaoInicio, 
      dataFabricacaoFim,
      dataValidadeInicio,
      dataValidadeFim,
      tagRfid 
    } = req.query;

    const filtros = {
      categoria,
      lote,
      dataFabricacaoInicio,
      dataFabricacaoFim,
      dataValidadeInicio,
      dataValidadeFim,
      tagRfid
    };

    const camposData = ['dataFabricacaoInicio', 'dataFabricacaoFim', 'dataValidadeInicio', 'dataValidadeFim'];
    for (const [campo, valor] of Object.entries(filtros)) {
      if (valor === undefined) continue;
      if (typeof valor !== 'string' || valor.length > 150 || (camposData.includes(campo) && !validadeIso(valor))) {
        return res.status(400).json({ erro: 'Informe filtros válidos para o inventário.' });
      }
      filtros[campo] = valor.trim();
    }
    if (dataFabricacaoInicio > dataFabricacaoFim || dataValidadeInicio > dataValidadeFim) {
      return res.status(400).json({ erro: 'A data final deve ser igual ou posterior à data inicial.' });
    }

    const dashboardData = await obterDadosDashboard(filtros);

    return res.status(200).json(dashboardData);

  } catch (error) {
    console.error("Erro ao buscar dados do dashboard:", error);
    return res.status(500).json({ erro: 'Não foi possível carregar os dados do painel.' });
  }
};
