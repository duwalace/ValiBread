import supabase from '../config/supabase.js';

const diaBrasilia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

/**
 * Conta pacotes ativos em estoque: EM_ESTOQUE + SEPARADO.
 * Exclui EXPEDIDO (já saíram fisicamente).
 */
export const contarTotalPacotes = async () => {
  const { count, error } = await supabase
    .from('pacote')
    .select('*', { count: 'exact', head: true })
    .in('status', ['EM_ESTOQUE', 'SEPARADO']);

  if (error) throw new Error(`Erro ao contar pacotes ativos: ${error.message}`);
  return count;
};

/**
 * Conta pacotes com status 'SEPARADO' — separados na expedição,
 * aguardando saída física. Fonte do card "Para Entrega" no dashboard.
 */
export const contarPacotesParaEntrega = async () => {
  const { count, error } = await supabase
    .from('pacote')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'SEPARADO');

  if (error) throw new Error(`Erro ao contar pacotes separados: ${error.message}`);
  return count;
};

/**
 * Busca lotes com data_validade dentro dos próximos N dias a partir de hoje.
 * Retorna cada lote com a contagem de pacotes vinculados.
 */
export const buscarLotesProximosVencimento = async (dias = 7) => {
  const hojeISO = diaBrasilia.format(new Date());
  const limite = new Date(Date.parse(hojeISO) + dias * 86_400_000);
  const limiteISO = limite.toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from('lote')
    .select('id_lote, codigo_lote, data_validade, produto ( nome ), pacote!inner ( id_pacote, status )')
    .in('pacote.status', ['EM_ESTOQUE', 'SEPARADO'])
    .gte('data_validade', hojeISO)
    .lte('data_validade', limiteISO);

  if (error) throw new Error(`Erro ao buscar lotes próximos ao vencimento: ${error.message}`);
  return data;
};

const selecionarPacote = (filtros) => `
  id_pacote,
  status,
  quantidade,
  data_fabricacao,
  lote!inner ( codigo_lote, data_fabricacao, data_validade, produto!inner ( nome ) ),
  rfid_etiqueta${filtros.tagRfid ? '!inner' : ''} ( epc, status )
`;

const aplicarFiltrosPacote = (query, filtros, prefixo = '') => {
  if (filtros.categoria) query = query.eq(prefixo + 'lote.produto.nome', filtros.categoria);
  if (filtros.lote) query = query.ilike(prefixo + 'lote.codigo_lote', `%${filtros.lote}%`);
  if (filtros.dataFabricacaoInicio) query = query.gte(prefixo + 'lote.data_fabricacao', filtros.dataFabricacaoInicio);
  if (filtros.dataFabricacaoFim) query = query.lte(prefixo + 'lote.data_fabricacao', filtros.dataFabricacaoFim);
  if (filtros.dataValidadeInicio) query = query.gte(prefixo + 'lote.data_validade', filtros.dataValidadeInicio);
  if (filtros.dataValidadeFim) query = query.lte(prefixo + 'lote.data_validade', filtros.dataValidadeFim);
  if (filtros.tagRfid) query = query.ilike(prefixo + 'rfid_etiqueta.epc', `%${filtros.tagRfid}%`);
  return query;
};

/** Movimentações no mês de Brasília, incluindo pacotes já expedidos. */
export const buscarMovimentacoesMesAtual = async (inicioMes, inicioProximoMes, filtros = {}) => {
  const dataEmUtc = dia => new Date(`${dia}T00:00:00-03:00`).toISOString();
  const campos = Object.values(filtros).some(Boolean)
    ? `tipo_movimentacao, data_hora, pacote!inner ( ${selecionarPacote(filtros)} )`
    : 'tipo_movimentacao, data_hora';

  return consultarPaginas(() => {
    const query = supabase.from('movimentacao_estoque').select(campos)
      .gte('data_hora', dataEmUtc(inicioMes)).lt('data_hora', dataEmUtc(inicioProximoMes))
      .order('id_movimentacao', { ascending: true });
    return aplicarFiltrosPacote(query, filtros, 'pacote.');
  }, 'movimentações do mês');
};

/** Busca os pacotes ativos. O serviço aplica a ordem FEFO. */
export const buscarInventarioFEFO = async (filtros = {}) =>
  consultarPaginas(() => {
    const query = supabase.from('pacote').select(selecionarPacote(filtros))
      .in('status', ['EM_ESTOQUE', 'SEPARADO'])
      .order('id_pacote', { ascending: true });
    return aplicarFiltrosPacote(query, filtros);
  }, 'inventário FEFO');

/**
 * Busca o inventário ativo FEFO, mas recebendo o cliente Supabase com 
 * o token do usuário injetado, garantindo Isolamento de Tenant via RLS.
 */
export const buscarInventarioFEFOSecure = async (filtros = {}, tenantSupabase) => {
  let query = tenantSupabase
    .from('pacote')
    .select(`
      id_pacote,
      lote!inner (
        id_lote,
        codigo_lote,
        data_fabricacao,
        data_validade,
        status,
        produto!inner ( id_produto, nome )
      ),
      rfid_etiqueta ( epc, status )
    `)
    .in('status', ['EM_ESTOQUE', 'SEPARADO'])
    .order('data_validade', { referencedTable: 'lote', ascending: true, nullsFirst: false });

  if (filtros.categoria) query = query.ilike('lote.produto.nome', `%${filtros.categoria}%`);
  if (filtros.lote) query = query.ilike('lote.codigo_lote', `%${filtros.lote}%`);
  if (filtros.dataFabricacaoInicio) query = query.gte('lote.data_fabricacao', filtros.dataFabricacaoInicio);
  if (filtros.dataFabricacaoFim) query = query.lte('lote.data_fabricacao', filtros.dataFabricacaoFim);
  if (filtros.dataValidadeInicio) query = query.gte('lote.data_validade', filtros.dataValidadeInicio);
  if (filtros.dataValidadeFim) query = query.lte('lote.data_validade', filtros.dataValidadeFim);
  if (filtros.tagRfid) query = query.ilike('rfid_etiqueta.epc', `%${filtros.tagRfid}%`);

  const { data, error } = await query;

  if (error) throw new Error(`Erro ao buscar inventário FEFO seguro: ${error.message}`);
  return data;
};

const TIPOS_RELATORIO = ['TODOS', 'Entrada', 'Saída', 'Transferência', 'Perda'];
const TAMANHO_PAGINA = 500;
const dataBrasilia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

const dataValida = valor => {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith('0000-')) {
    return false;
  }

  const data = new Date(`${valor}T00:00:00Z`);
  return Number.isFinite(data.getTime()) && data.toISOString().startsWith(valor);
};

export const validarFiltrosRelatorio = ({ tipo, dataInicio, dataFim }, exigirPeriodo = false) => {
  if (exigirPeriodo && (dataInicio === undefined || dataFim === undefined)) {
    return 'Informe as datas de início e fim.';
  }
  if ([dataInicio, dataFim].some(data => data !== undefined && !dataValida(data))) {
    return 'Informe datas válidas no formato AAAA-MM-DD.';
  }
  if (dataInicio && dataFim && dataFim < dataInicio) {
    return 'A data final deve ser igual ou posterior à data inicial.';
  }
  if (tipo !== undefined && !TIPOS_RELATORIO.includes(tipo)) {
    return 'Tipo de movimentação inválido.';
  }

  return null;
};

const consultarPaginas = async (montarConsulta, fonte) => {
  const registros = [];

  while (true) {
    const inicio = registros.length;
    const { data, error } = await montarConsulta().range(inicio, inicio + TAMANHO_PAGINA - 1);
    if (error) throw new Error(`Erro ao consultar ${fonte}: ${error.message}`);
    if (!data?.length) return registros;

    registros.push(...data);
    if (data.length < TAMANHO_PAGINA) return registros;
  }
};

const normalizarDataHora = dataHora => (
  dataHora && !/(Z|[+-]\d{2}(?::?\d{2})?)$/i.test(dataHora) ? `${dataHora}Z` : dataHora
);

const consultarMovimentacoesRelatorio = ({ tipo, dataInicio, dataFim }) =>
  consultarPaginas(() => {
    let query = supabase
      .from('movimentacao_estoque')
      .select(`
        id_movimentacao,
        tipo_movimentacao,
        data_hora,
        pacote (
          id_pacote,
          quantidade,
          rfid_etiqueta ( epc, status ),
          lote ( codigo_lote, produto ( nome ) )
        )
      `)
      .order('data_hora', { ascending: false })
      .order('id_movimentacao', { ascending: false });

    if (tipo && tipo !== 'TODOS') query = query.eq('tipo_movimentacao', tipo);
    // Os limites correspondem à meia-noite de Brasília, convertida para UTC.
    if (dataInicio) query = query.gte('data_hora', new Date(`${dataInicio}T00:00:00-03:00`).toISOString());
    if (dataFim) query = query.lt('data_hora', new Date(`${dataFim}T24:00:00-03:00`).toISOString());

    return query;
  }, 'movimentações');

const consultarPerdasRelatorio = ({ dataInicio, dataFim }) =>
  consultarPaginas(() => {
    let query = supabase
      .from('pacote')
      .select(`
        id_pacote,
        quantidade,
        lote!inner ( id_lote, codigo_lote, data_validade, produto ( nome ) )
      `)
      .in('status', ['EM_ESTOQUE', 'SEPARADO'])
      .lt('lote.data_validade', dataBrasilia.format(new Date()))
      .order('id_pacote', { ascending: true });

    if (dataInicio) query = query.gte('lote.data_validade', dataInicio);
    if (dataFim) query = query.lte('lote.data_validade', dataFim);

    return query;
  }, 'perdas');

/**
 * Prévias e arquivos usam os mesmos dados. As perdas seguem a definição
 * de itens vencidos do painel de estoque.
 */
export const buscarRelatorioCompleto = async (filtros = {}) => {
  const { tipo } = filtros;
  const [movimentacoes, perdas] = await Promise.all([
    tipo === 'Perda' ? [] : consultarMovimentacoesRelatorio(filtros),
    tipo && tipo !== 'TODOS' && tipo !== 'Perda' ? [] : consultarPerdasRelatorio(filtros),
  ]);

  const resultados = [
    ...movimentacoes.map(item => ({ ...item, data_hora: normalizarDataHora(item.data_hora) })),
    ...perdas.map(pacote => ({
      id_movimentacao: `perda-${pacote.lote.id_lote}-${pacote.id_pacote}`,
      tipo_movimentacao: 'Perda',
      data_hora: `${pacote.lote.data_validade}T00:00:00-03:00`,
      pacote,
    })),
  ];

  return resultados.sort((a, b) => new Date(b.data_hora) - new Date(a.data_hora));
};
