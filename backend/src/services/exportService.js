import exceljs from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { randomUUID } from 'node:crypto';
import { buscarRelatorioCompleto } from '../models/dashboardModel.js';
import supabase from '../config/supabase.js';

const dataHoraBrasilia = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

// Pacotes antigos ficaram com quantidade 0 (valor padrão da coluna): sem quantidade informada.
const quantidadeDoPacote = (pacote) =>
  Number.isInteger(pacote?.quantidade) && pacote.quantidade > 0 ? pacote.quantidade : null;

export const gerarRelatorioPersonalizado = async (filtros, idUsuario, formato) => {
  const dadosBrutos = await buscarRelatorioCompleto(filtros);

  const dados = dadosBrutos.map(item => [
    item.data_hora ? dataHoraBrasilia.format(new Date(item.data_hora)) : '',
    item.tipo_movimentacao,
    item.pacote?.lote?.produto?.nome || 'Desconhecido',
    item.pacote?.lote?.codigo_lote  || 'N/A',
    quantidadeDoPacote(item.pacote),
  ]);

  const colunas = ['Data/Hora', 'Tipo', 'Produto', 'Lote', 'Quantidade'];
  const totalUnidades = dados.reduce((total, linha) => total + (linha[4] ?? 0), 0);
  const tipoLabel = filtros.tipo || 'TODOS';
  const titulo = `Relatório de Movimentações (${tipoLabel})`;

  if (formato === 'EXCEL') {
    const workbook = new exceljs.Workbook();
    const worksheet = workbook.addWorksheet('Relatório');

    worksheet.addRow(colunas);
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFE68A00' }, // Âmbar do Warm Industrial
    };
    headerRow.alignment = { horizontal: 'center' };

    dados.forEach(linha => {
      const row = worksheet.addRow([...linha.slice(0, 4), linha[4] ?? '—']);
      row.getCell(5).alignment = { horizontal: 'right' };
      // Destaca linhas de perda em vermelho claro
      if (linha[1] === 'Perda') {
        row.eachCell(cell => {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFFDE8E8' },
          };
        });
      }
    });

    worksheet.columns.forEach(column => {
      column.width = 22;
    });
    const totalRow = worksheet.addRow(['', '', '', 'Total de unidades', totalUnidades]);
    totalRow.font = { bold: true };
    totalRow.getCell(5).alignment = { horizontal: 'right' };

    const buffer = await workbook.xlsx.writeBuffer();
    await registrarExport(buffer, 'EXCEL', idUsuario, tipoLabel);
    return buffer;
  }

  if (formato === 'PDF') {
    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.text(titulo, 14, 15);

    // Filtros aplicados no cabeçalho do PDF
    doc.setFontSize(10);
    const sub = `Período: ${filtros.dataInicio || 'Início'} a ${filtros.dataFim || 'Hoje'}`;
    doc.text(sub, 14, 22);

    autoTable(doc, {
      startY: 28,
      head: [colunas],
      body: dados.map(linha => [...linha.slice(0, 4), linha[4] != null ? `${linha[4].toLocaleString('pt-BR')} un.` : '—']),
      foot: [['', '', '', 'Total de unidades', `${totalUnidades.toLocaleString('pt-BR')} un.`]],
      showFoot: 'lastPage',
      footStyles: { fillColor: [245, 240, 235], textColor: [40, 40, 40], fontStyle: 'bold', halign: 'right' },
      columnStyles: { 4: { halign: 'right' } },
      theme: 'grid',
      headStyles: {
        fillColor: [230, 138, 0], // Âmbar
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [245, 240, 235], // Cinza Quente
      },
      // Destaca linhas de perda com fundo avermelhado
      didParseCell(data) {
        if (data.section === 'body' && dados[data.row.index]?.[1] === 'Perda') {
          data.cell.styles.fillColor = [253, 232, 232];
          data.cell.styles.textColor = [180, 30, 30];
        }
      },
      styles: {
        fontSize: 10,
        cellPadding: 3,
      },
    });

    const buffer = Buffer.from(doc.output('arraybuffer'));
    await registrarExport(buffer, 'PDF', idUsuario, tipoLabel);
    return buffer;
  }

  throw new Error(`Formato ${formato} não suportado.`);
};

const registrarExport = async (buffer, formato, idUsuario, tipo) => {
  try {
    const nomeSeguro = tipo.replace(/[^a-zA-Z0-9_\-]/g, '_');
    const fileName = `Dashboard_${nomeSeguro}_${randomUUID()}.${formato === 'EXCEL' ? 'xlsx' : 'pdf'}`;
    const contentType = formato === 'EXCEL'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'application/pdf';

    const bucket = supabase.storage.from('chatbot_exports');
    const { error: uploadError } = await bucket.upload(fileName, buffer, {
      contentType,
      cacheControl: '0',
    });

    if (uploadError) {
      console.error('Erro ao fazer upload para o Supabase no dashboard:', uploadError);
      return;
    }

    const { error } = await supabase.from('chatbot_export').insert([{
      id_usuario: idUsuario,
      nome_arquivo: fileName,
      url_arquivo: `storage://chatbot_exports/${fileName}`,
    }]);
    if (error) {
      if (error.code) await bucket.remove([fileName]);
      console.error('[Dashboard] Falha ao registrar a exportação:', error.code ?? 'sem conexão');
    }

  } catch (error) {
    console.error('Erro ao registrar export do dashboard:', error);
  }
};
