import { gerarRelatorioPersonalizado } from '../services/exportService.js';
import { validarFiltrosRelatorio } from '../models/dashboardModel.js';

export const exportarInventario = async (req, res) => {
  try {
    const { formato = 'PDF', tipo, dataInicio, dataFim } = req.query;
    const formatoNormalizado = typeof formato === 'string' ? formato.toUpperCase() : '';
    if (!['PDF', 'EXCEL'].includes(formatoNormalizado)) {
      return res.status(400).json({ erro: 'Selecione o formato PDF ou Excel.' });
    }

    const filtros = { tipo, dataInicio, dataFim };
    const erro = validarFiltrosRelatorio(filtros);
    if (erro) return res.status(400).json({ erro });

    const buffer = await gerarRelatorioPersonalizado(filtros, req.usuario.id_usuario, formatoNormalizado);

    if (formatoNormalizado === 'EXCEL') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename=relatorio_movimentacao.xlsx');
    } else {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename=relatorio_movimentacao.pdf');
    }

    return res.status(200).send(buffer);
  } catch (error) {
    console.error('Erro na exportação:', error);
    return res.status(500).json({ erro: 'Não foi possível gerar o arquivo do relatório.' });
  }
};
