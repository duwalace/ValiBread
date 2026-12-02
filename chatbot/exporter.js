import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { randomUUID } from 'node:crypto';
import supabase from './db.js';

/**
 * Gera e registra um relatório no Supabase para o usuário da sessão.
 * @returns {Promise<{id_export: number, nome_arquivo: string}>} Referência para download autenticado
 */
export const gerarExportacao = async (dados, nomeArquivo, titulo, id_usuario, formato) => {
  if (!dados || dados.length === 0) {
    throw new Error('Nenhum dado disponível para exportar.');
  }
  if (!Number.isSafeInteger(id_usuario) || id_usuario <= 0) {
    throw new Error('A exportação exige uma sessão válida.');
  }
  if (formato !== 'PDF' && formato !== 'Excel') {
    throw new Error('Formato de exportação inválido.');
  }

  const pdf = formato === 'PDF';
  const buffer = pdf ? gerarPdf(dados, titulo) : await gerarPlanilha(dados, titulo);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const nomeSeguro = nomeArquivo.replace(/[^a-z0-9_-]/gi, '_');
  const fileName = `${nomeSeguro}_${timestamp}_${randomUUID()}.${pdf ? 'pdf' : 'xlsx'}`;

  const bucket = supabase.storage.from('chatbot_exports');
  const { error: uploadError } = await bucket.upload(fileName, buffer, {
    contentType: pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    cacheControl: '0',
  });

  if (uploadError) {
    console.error('[Chatbot] Falha ao fazer upload do relatório:', uploadError);
    throw new Error('Falha ao salvar o relatório no armazenamento.');
  }

  const { data, error } = await supabase.from('chatbot_export').insert({
    id_usuario,
    nome_arquivo: fileName,
    url_arquivo: `storage://chatbot_exports/${fileName}`,
  }).select('id_export,nome_arquivo').single();
  if (error) {
    // Uma falha de conexão pode ocorrer após a gravação do registro.
    if (error.code) await bucket.remove([fileName]);
    console.error('[Chatbot] Falha ao registrar a exportação:', error.code ?? 'sem conexão');
    throw new Error('Falha ao registrar o relatório para download.');
  }

  return data;
};

async function gerarPlanilha(dados, titulo) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ValiBread Chatbot';
  workbook.created = new Date();

  const nomeAba = titulo.replace(/[\\/*?:\[\]]/g, ' ').trim().substring(0, 31).trim().replace(/^'+|'+$/g, '');
  const sheet = workbook.addWorksheet(nomeAba || 'Relatório');

  // ── Estilo do cabeçalho ──────────────────────────────────────────────────
  const headerStyle = {
    fill: {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1A1A2E' }, // Azul escuro ValiBread
    },
    font: {
      bold: true,
      color: { argb: 'FFFFFFFF' },
      size: 11,
    },
    alignment: { horizontal: 'center', vertical: 'middle' },
    border: {
      bottom: { style: 'thin', color: { argb: 'FFE94560' } },
    },
  };

  // ── Colunas baseadas nas chaves do primeiro objeto ───────────────────────
  const colunas = Object.keys(dados[0]);
  sheet.columns = colunas.map((chave) => ({
    header: formatarCabecalho(chave),
    key: chave,
    width: Math.max(chave.length + 6, 18),
  }));

  // Aplica estilo no cabeçalho (linha 1)
  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = headerStyle.font;
    cell.fill = headerStyle.fill;
    cell.alignment = headerStyle.alignment;
    cell.border = headerStyle.border;
  });

  // ── Linhas de dados ──────────────────────────────────────────────────────
  dados.forEach((item, index) => {
    const row = sheet.addRow(item);
    row.height = 20;

    // Zebra striping
    if (index % 2 === 1) {
      row.eachCell((cell) => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF0F0F5' },
        };
      });
    }

    row.eachCell((cell) => {
      cell.alignment = { vertical: 'middle' };
      cell.border = {
        bottom: { style: 'hair', color: { argb: 'FFCCCCCC' } },
      };
    });
  });

  // ── Rodapé com data/hora de geração ─────────────────────────────────────
  const linhaRodape = sheet.rowCount + 2;
  sheet.getCell(`A${linhaRodape}`).value =
    `Gerado em: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} | Total de registros: ${dados.length}`;
  sheet.getCell(`A${linhaRodape}`).font = { italic: true, color: { argb: 'FF888888' }, size: 9 };

  return workbook.xlsx.writeBuffer();
}

function gerarPdf(dados, titulo) {
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4', compress: true });
  const margem = 14;
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const colunas = Object.keys(dados[0]);
  const geradoEm = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });

  doc.setProperties({ title: titulo, creator: 'ValiBread Chatbot' });
  doc.setFont('helvetica', 'bold').setFontSize(16);
  const linhasTitulo = doc.splitTextToSize(titulo, largura - margem * 2);
  const yDetalhes = 16 + linhasTitulo.length * 7;

  autoTable(doc, {
    margin: { top: yDetalhes + 6, right: margem, bottom: 16, left: margem },
    head: [colunas.map(formatarCabecalho)],
    body: dados.map((item) => colunas.map((coluna) => String(item[coluna] ?? ''))),
    theme: 'striped',
    headStyles: { fillColor: [26, 26, 46], textColor: 255 },
    styles: { fontSize: 9, cellPadding: 2, overflow: 'linebreak', valign: 'middle' },
    rowPageBreak: 'avoid',
    willDrawPage() {
      doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(26, 26, 46);
      doc.text(linhasTitulo, margem, 16);
      doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(85);
      doc.text(`Gerado em: ${geradoEm} | Total de registros: ${dados.length}`, margem, yDetalhes);
    },
  });

  const totalPaginas = doc.getNumberOfPages();
  for (let pagina = 1; pagina <= totalPaginas; pagina++) {
    doc.setPage(pagina).setFont('helvetica', 'normal').setFontSize(9).setTextColor(85);
    doc.text(`Página ${pagina} de ${totalPaginas}`, largura - margem, altura - 8, { align: 'right' });
  }

  return Buffer.from(doc.output('arraybuffer'));
}

/**
 * Converte snake_case para "Título Legível".
 * @param {string} chave - ex: 'total_perdas'
 * @returns {string} - ex: 'Total Perdas'
 */
function formatarCabecalho(chave) {
  return chave
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
