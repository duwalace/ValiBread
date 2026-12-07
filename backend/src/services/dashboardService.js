import { buscarMovimentacoesMesAtual, buscarInventarioFEFO } from '../models/dashboardModel.js';
import { listarAlertas } from '../models/estoqueModel.js';
import supabase from '../config/supabase.js';

const calendario = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dataBrasilia = (data) => calendario.format(data);
const DIA_MS = 86_400_000;

// As datas já vêm com fuso; um valor antigo sem fuso está em UTC.
const dataComFuso = (valor) => valor && !/(Z|[+-]\d{2}:?\d{2})$/i.test(valor) ? valor + 'Z' : valor;
const formatarData = (data) => data ? data.split('-').reverse().join('/') : '';

export const obterDadosDashboard = async (filtros) => {
  const agora = new Date();
  const hoje = dataBrasilia(agora);
  const mes = hoje.slice(0, 7);
  const inicioMes = new Date(mes + '-01T00:00:00Z');
  const fimMes = new Date(inicioMes);
  fimMes.setUTCMonth(fimMes.getUTCMonth() + 1);

  const [inventario, movimentos, alertas, produtos] = await Promise.all([
    buscarInventarioFEFO(filtros),
    buscarMovimentacoesMesAtual(mes + '-01', fimMes.toISOString().slice(0, 10), filtros),
    listarAlertas(),
    supabase.from('produto').select('id_produto, nome, estoque_minimo'),
  ]);

  if (produtos.error) throw new Error('Erro ao buscar produtos: ' + produtos.error.message);

  const gruposValidade = [
    { nome: 'Até 3 dias', quantidade: 0, cor: 'hsl(17, 85%, 59%)' },
    { nome: '4 a 5 dias', quantidade: 0, cor: 'hsl(38, 92%, 63%)' },
    { nome: '6 a 7 dias', quantidade: 0, cor: 'hsl(52, 70%, 67%)' },
  ];
  const gruposVencidos = [
    { nome: '1 a 3 dias de atraso', quantidade: 0, cor: 'hsl(16, 92%, 66%)' },
    { nome: '4 a 6 dias de atraso', quantidade: 0, cor: 'hsl(0, 85%, 65%)' },
    { nome: '7 dias ou mais de atraso', quantidade: 0, cor: 'hsl(345, 67%, 57%)' },
  ];
  let totalCriticos = 0;
  let totalVencidos = 0;
  // Pacotes que já venceram e cuja validade caiu dentro do mês atual.
  let vencidosMes = 0;
  let marcadosEntrega = 0;
  const inventarioAtivoFEFO = inventario.map(pacote => {
    const lote = pacote.lote;
    const dias = lote.data_validade ? Math.round((Date.parse(lote.data_validade) - Date.parse(hoje)) / DIA_MS) : null;
    if (pacote.status === 'SEPARADO') marcadosEntrega++;
    if (dias !== null && dias < 0) {
      totalVencidos++;
      if (lote.data_validade.slice(0, 7) === mes) vencidosMes++;
      gruposVencidos[dias >= -3 ? 0 : dias >= -6 ? 1 : 2].quantidade++;
    } else if (dias !== null && dias <= 7) {
      totalCriticos++;
      gruposValidade[dias <= 3 ? 0 : dias <= 5 ? 1 : 2].quantidade++;
    }
    const etiquetas = Array.isArray(pacote.rfid_etiqueta)
      ? pacote.rfid_etiqueta
      : [pacote.rfid_etiqueta].filter(Boolean);
    return {
      idPacote: pacote.id_pacote,
      tagRfid: etiquetas.find(etiqueta => etiqueta.status === 'ATIVO')?.epc ?? etiquetas[0]?.epc ?? '',
      nome: lote.produto.nome,
      lote: lote.codigo_lote,
      // Pacotes antigos ficaram com 0 (valor padrão da coluna): sem quantidade informada.
      quantidade: Number.isInteger(pacote.quantidade) && pacote.quantidade > 0 ? pacote.quantidade : null,
      // A fabricação exata fica no pacote; o lote guarda a do primeiro pacote.
      dataFabricacao: formatarData(pacote.data_fabricacao ?? lote.data_fabricacao),
      dataValidade: formatarData(lote.data_validade),
      diasRestantes: dias,
      status: dias === null ? 'Sem validade' : dias + ' dias',
      critico: dias !== null && dias <= 7,
      highlight: dias !== null && dias <= 7,
    };
  }).sort((a, b) => (a.diasRestantes ?? Infinity) - (b.diasRestantes ?? Infinity) || a.idPacote - b.idPacote);

  const semanas = [];
  const semanaDoDia = new Map();
  const rotuloMes = inicioMes.toLocaleDateString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', '');
  for (let timestamp = inicioMes.getTime(); timestamp < fimMes.getTime();) {
    const inicio = new Date(timestamp);
    const fim = new Date(Math.min(timestamp + ((7 - inicio.getUTCDay()) % 7) * DIA_MS, fimMes.getTime() - DIA_MS));
    const primeiroDia = inicio.getUTCDate();
    const ultimoDia = fim.getUTCDate();
    const nome = (primeiroDia === ultimoDia ? primeiroDia : primeiroDia + '–' + ultimoDia) + ' ' + rotuloMes;
    const semana = { nome, entradas: 0, saidas: 0 };
    semanas.push(semana);
    for (; timestamp <= fim.getTime(); timestamp += DIA_MS) {
      semanaDoDia.set(new Date(timestamp).toISOString().slice(0, 10), semana);
    }
  }

  for (const movimento of movimentos) {
    if (!movimento.data_hora) continue;
    const data = new Date(dataComFuso(movimento.data_hora));
    if (!Number.isFinite(data.getTime())) continue;
    const semana = semanaDoDia.get(dataBrasilia(data));
    if (!semana) continue;
    const tipo = movimento.tipo_movimentacao?.toLowerCase();
    if (tipo === 'entrada') semana.entradas++;
    if (tipo === 'saída' || tipo === 'saida') semana.saidas++;
  }

  return {
    visaoGeral: { totalItens: inventarioAtivoFEFO.length, marcadosEntrega },
    alertaValidade: { totalCriticos, grupos: gruposValidade, vencidosMes },
    itensVencidos: { totalVencidos, grupos: gruposVencidos },
    movimentacaoMes: semanas,
    inventarioAtivoFEFO,
    alertasRecentes: alertas.registros.map(alerta => ({ ...alerta, data_hora: dataComFuso(alerta.data_hora) })),
    totalAlertasRegistrados: alertas.total,
    geradoEm: agora.toISOString(),
    produtosComEstoqueBaixo: produtos.data ?? [],
  };
};
