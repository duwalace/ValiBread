import supabase from '../config/supabase.js';

const TIPOS_VALIDOS = ['Entrada', 'Saída', 'Transferência'];

// ── SELECT completo reutilizável ──────────────────────────────────
const SELECT_MOVIMENTACAO = `
  id_movimentacao,
  tipo_movimentacao,
  data_hora,
  id_pacote,
  id_usuario,
  id_leitor,
  pacote (
    id_pacote,
    status,
    data_fabricacao,
    lote (
      id_lote,
      codigo_lote,
      id_produto,
      data_fabricacao,
      produto ( id_produto, nome )
    )
  ),
  usuario ( nome, email ),
  leitor_rfid ( codigo_equipamento, localizacao )
`;

// movimentacao_estoque.data_hora é "timestamp without time zone" e guarda o horário em UTC.
// O Supabase devolve o valor sem fuso, e o navegador o leria como horário local (3 h a mais).
const comFusoUtc = (valor) =>
  typeof valor === 'string' && valor && !/(Z|[+-]\d{2}:?\d{2})$/i.test(valor) ? `${valor}Z` : valor;
const normalizarHorario = (mov) => (mov ? { ...mov, data_hora: comFusoUtc(mov.data_hora) } : mov);

// Converte um dia de Brasília no instante UTC equivalente, no mesmo formato da coluna.
const inicioDoDiaEmUtc = (dia) => new Date(`${dia}T00:00:00-03:00`).toISOString();
const diaValido = (dia) => typeof dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dia) &&
  !Number.isNaN(new Date(`${dia}T00:00:00Z`).getTime());
const diaSeguinte = (dia) => {
  const data = new Date(`${dia}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + 1);
  return data.toISOString().slice(0, 10);
};

// Exclusões e restaurações não geram linha em movimentacao_estoque: ficam em historico_cadastro_rfid.
// Elas entram no histórico como eventos próprios, sem alterar os totais de entradas e saídas.
const EVENTOS_PACOTE = { EXCLUSAO: 'Exclusão', RESTAURACAO: 'Restauração' };
const TIPOS_EVENTO = Object.values(EVENTOS_PACOTE);
const SELECT_PACOTE_EVENTO = `
  id_pacote,
  status,
  data_fabricacao,
  lote (
    id_lote,
    codigo_lote,
    id_produto,
    data_fabricacao,
    produto ( id_produto, nome )
  )
`;

const listarEventosPacote = async (filtros = {}) => {
  if (filtros.tipo && !TIPOS_EVENTO.includes(filtros.tipo)) return [];
  const acoes = Object.keys(EVENTOS_PACOTE).filter(acao => !filtros.tipo || EVENTOS_PACOTE[acao] === filtros.tipo);

  let query = supabase
    .from('historico_cadastro_rfid')
    .select('id_evento, acao, id_pacote, id_produto, produto, id_usuario, operador, id_leitor, data_hora, usuario ( nome, email )')
    .in('acao', acoes)
    .order('data_hora', { ascending: false });
  // data_hora aqui é timestamptz: o deslocamento de Brasília é respeitado pelo banco.
  if (diaValido(filtros.data_inicio)) query = query.gte('data_hora', `${filtros.data_inicio}T00:00:00-03:00`);
  if (diaValido(filtros.data_fim)) query = query.lt('data_hora', `${diaSeguinte(filtros.data_fim)}T00:00:00-03:00`);
  if (filtros.id_pacote) query = query.eq('id_pacote', Number(filtros.id_pacote));
  if (filtros.id_produto) query = query.eq('id_produto', Number(filtros.id_produto));

  const { data: eventos, error } = await query;
  if (error) {
    // Sem a migração de exclusão lógica, o histórico continua mostrando as movimentações.
    console.error('[movimentacaoModel] Falha ao buscar exclusões:', error.message);
    return [];
  }
  if (!eventos?.length) return [];

  const ids = [...new Set(eventos.map(evento => evento.id_pacote))];
  const { data: pacotes, error: erroPacotes } = await supabase
    .from('pacote').select(SELECT_PACOTE_EVENTO).in('id_pacote', ids);
  if (erroPacotes) console.error('[movimentacaoModel] Falha ao buscar pacotes excluídos:', erroPacotes.message);
  const pacotePorId = new Map((pacotes ?? []).map(pacote => [pacote.id_pacote, pacote]));

  return eventos.map(evento => ({
    id_movimentacao: `evento-${evento.id_evento}`,
    tipo_movimentacao: EVENTOS_PACOTE[evento.acao],
    data_hora: new Date(evento.data_hora).toISOString(),
    id_pacote: evento.id_pacote,
    id_usuario: evento.id_usuario,
    id_leitor: evento.id_leitor ?? null,
    pacote: pacotePorId.get(evento.id_pacote) ?? {
      id_pacote: evento.id_pacote, status: null, data_fabricacao: null,
      lote: { codigo_lote: null, id_produto: evento.id_produto, data_fabricacao: null, produto: { id_produto: evento.id_produto, nome: evento.produto } },
    },
    usuario: evento.usuario ?? (evento.operador ? { nome: evento.operador, email: null } : null),
    leitor_rfid: null,
  }));
};

const maisRecentePrimeiro = (a, b) => Date.parse(b.data_hora) - Date.parse(a.data_hora);

/**
 * Lista movimentações com filtros opcionais.
 * @param {object} filtros - { tipo, data_inicio, data_fim, id_produto, id_pacote }
 */
export const listarMovimentacoes = async (filtros = {}) => {
  const eventos = listarEventosPacote(filtros).catch((error) => {
    console.error('[movimentacaoModel] Falha ao buscar exclusões:', error.message);
    return [];
  });
  if (TIPOS_EVENTO.includes(filtros.tipo)) return eventos;

  let query = supabase
    .from('movimentacao_estoque')
    .select(SELECT_MOVIMENTACAO)
    .order('data_hora', { ascending: false });

  if (filtros.tipo) {
    query = query.eq('tipo_movimentacao', filtros.tipo);
  }
  // A coluna não tem fuso: um "-03:00" no filtro seria ignorado pelo banco.
  // Por isso o dia de Brasília é convertido para UTC antes da consulta.
  if (diaValido(filtros.data_inicio)) {
    query = query.gte('data_hora', inicioDoDiaEmUtc(filtros.data_inicio));
  }
  if (diaValido(filtros.data_fim)) {
    query = query.lt('data_hora', inicioDoDiaEmUtc(diaSeguinte(filtros.data_fim)));
  }
  if (filtros.id_pacote) {
    query = query.eq('id_pacote', Number(filtros.id_pacote));
  }

  const { data, error } = await query;
  if (error) throw new Error(`Erro ao listar movimentações: ${error.message}`);

  // Filtro por id_produto é feito em memória pois o Supabase não suporta
  // filtros em colunas de tabelas relacionadas via query params diretamente
  let lista = (data ?? []).map(normalizarHorario);
  if (filtros.id_produto) {
    const idProduto = Number(filtros.id_produto);
    lista = lista.filter(m => m.pacote?.lote?.id_produto === idProduto);
  }

  return [...lista, ...await eventos].sort(maisRecentePrimeiro);
};

/**
 * Lista todo o histórico de movimentações de um pacote específico.
 * @param {number} id_pacote
 */
export const listarMovimentacoesPorPacote = async (id_pacote) => {
  const { data, error } = await supabase
    .from('movimentacao_estoque')
    .select(SELECT_MOVIMENTACAO)
    .eq('id_pacote', Number(id_pacote))
    .order('data_hora', { ascending: false });

  if (error) throw new Error(`Erro ao buscar histórico do pacote: ${error.message}`);
  const eventos = await listarEventosPacote({ id_pacote });
  return [...(data ?? []).map(normalizarHorario), ...eventos].sort(maisRecentePrimeiro);
};

/**
 * Registra uma nova movimentação manual.
 * @param {object} dados - { tipo_movimentacao, id_pacote, observacao, id_usuario }
 */
export const registrarMovimentacao = async ({ tipo_movimentacao, id_pacote, observacao, id_usuario }) => {
  if (!TIPOS_VALIDOS.includes(tipo_movimentacao)) {
    throw new Error(`Tipo de movimentação inválido. Use: ${TIPOS_VALIDOS.join(', ')}`);
  }

  const payload = {
    tipo_movimentacao,
    id_pacote: Number(id_pacote),
    id_usuario: id_usuario ? Number(id_usuario) : null,
  };

  const { data, error } = await supabase
    .from('movimentacao_estoque')
    .insert([payload])
    .select(SELECT_MOVIMENTACAO)
    .single();

  if (error) throw new Error(`Erro ao registrar movimentação: ${error.message}`);
  return normalizarHorario(data);
};
