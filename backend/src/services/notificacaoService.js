import supabase from '../config/supabase.js';

// Notificações do sino do painel, montadas na hora a partir do banco.
// Nada fica salvo: quando o problema é resolvido, a notificação some.

const diaBrasilia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const DIA_MS = 86_400_000;
const EM_ESTOQUE = ['EM_ESTOQUE', 'SEPARADO'];
const GESTAO = ['Administrador', 'Gerente'];

// Validade: avisa a partir de 7 dias antes (mesmo limite do "crítico" do dashboard).
export const DIAS_AVISO_VALIDADE = 7;
// Leitor em uso sem sinal há mais que isso (o heartbeat chega a cada poucos segundos).
export const MINUTOS_LEITOR_SEM_SINAL = 5;
export const LIMITE_NOTIFICACOES = 30;

const PRIORIDADE = { vencido: 0, leitor: 1, vencendo: 2, estoque: 3, cadastro: 4 };

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const formatarDia = (iso) => iso.split('-').reverse().join('/');
const comFuso = (valor) => valor && !/(Z|[+-]\d{2}:?\d{2})$/i.test(valor) ? `${valor}Z` : valor;
const diaSeguinte = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) + DIA_MS).toISOString().slice(0, 10);

function notificacoesValidade(pacotes, hoje) {
  const lotes = new Map();
  for (const pacote of pacotes) {
    const lote = pacote.lote;
    if (!lote?.data_validade) continue;
    const dias = Math.round((Date.parse(lote.data_validade) - Date.parse(hoje)) / DIA_MS);
    if (dias > DIAS_AVISO_VALIDADE) continue;
    const atual = lotes.get(lote.id_lote) ?? { lote, dias, pacotes: 0 };
    atual.pacotes++;
    lotes.set(lote.id_lote, atual);
  }

  return [...lotes.values()].map(({ lote, dias, pacotes }) => {
    const produto = lote.produto?.nome ?? 'Produto';
    const qtd = plural(pacotes, 'pacote', 'pacotes');
    const extra = { dias, pacotes, data_validade: lote.data_validade };
    if (dias < 0) {
      return {
        id: `vencido:${lote.id_lote}`,
        tipo: 'vencido',
        titulo: 'Produto vencido no estoque',
        descricao: `${produto} (lote ${lote.codigo_lote}) venceu em ${formatarDia(lote.data_validade)}. ${qtd} ainda no estoque.`,
        // Venceu no fim do dia da validade: a partir da meia-noite seguinte, em Brasília.
        data: new Date(`${diaSeguinte(lote.data_validade)}T00:00:00-03:00`).toISOString(),
        link: '/admin/estoque',
        ...extra,
      };
    }
    const quando = dias === 0 ? 'vence hoje' : dias === 1 ? 'vence amanhã' : `vence em ${dias} dias`;
    return {
      id: `vencendo:${lote.id_lote}`,
      tipo: 'vencendo',
      titulo: 'Produto perto da validade',
      descricao: `${produto} (lote ${lote.codigo_lote}) ${quando} (${formatarDia(lote.data_validade)}). ${qtd} no estoque.`,
      data: null,
      link: '/admin/estoque',
      ...extra,
    };
  });
}

// Mesma conta do dashboard (cards "A vencer" e "Vencidos"): por pacote.
function resumoValidade(validade) {
  const resumo = { pacotes_vencidos: 0, pacotes_a_vencer: 0, lotes_vencidos: 0, lotes_a_vencer: 0 };
  for (const item of validade) {
    if (item.tipo === 'vencido') {
      resumo.pacotes_vencidos += item.pacotes;
      resumo.lotes_vencidos++;
    } else {
      resumo.pacotes_a_vencer += item.pacotes;
      resumo.lotes_a_vencer++;
    }
  }
  return resumo;
}

function notificacoesEstoqueBaixo(produtos, pacotes) {
  const contagem = new Map();
  for (const pacote of pacotes) {
    const id = pacote.lote?.produto?.id_produto;
    if (id != null) contagem.set(id, (contagem.get(id) ?? 0) + 1);
  }
  return produtos
    .filter((produto) => produto.estoque_minimo > 0 && (contagem.get(produto.id_produto) ?? 0) < produto.estoque_minimo)
    .map((produto) => {
      const atual = contagem.get(produto.id_produto) ?? 0;
      return {
        id: `estoque:${produto.id_produto}`,
        tipo: 'estoque',
        titulo: 'Estoque baixo',
        descricao: `${produto.nome} tem ${plural(atual, 'pacote', 'pacotes')} no estoque. O mínimo é ${produto.estoque_minimo}.`,
        data: null,
        link: '/admin/estoque',
      };
    });
}

function notificacoesLeitores(leitores, usos, agora, { gestao, idUsuario }) {
  const leitoresPorId = new Map(leitores.map((leitor) => [leitor.id_leitor, leitor]));
  const limite = agora.getTime() - MINUTOS_LEITOR_SEM_SINAL * 60_000;

  return usos.flatMap((uso) => {
    const leitor = leitoresPorId.get(uso.id_leitor);
    if (!leitor) return [];
    // A gestão vê todos os leitores; o operador só o leitor que está com ele.
    if (!gestao && uso.id_usuario !== idUsuario) return [];
    const ultimoSinal = comFuso(leitor.ultimo_sinal_em);
    if (ultimoSinal && Date.parse(ultimoSinal) >= limite) return [];
    // O uso começou há pouco: o leitor ainda pode estar ligando.
    if (!ultimoSinal && Date.parse(comFuso(uso.iniciado_em)) >= limite) return [];

    return [{
      // Um novo período sem sinal gera uma notificação nova (não lida).
      id: `leitor:${leitor.id_leitor}:${ultimoSinal ?? 'nunca'}`,
      tipo: 'leitor',
      titulo: 'Leitor RFID sem sinal',
      descricao: `${leitor.codigo_equipamento} (${leitor.localizacao}) está em uso por ${uso.operador}, `
        + (ultimoSinal ? 'mas parou de enviar sinal.' : 'mas nunca enviou sinal.'),
      data: ultimoSinal ?? null,
      link: gestao ? '/admin/leitores' : '/admin/cadastro-rfid',
    }];
  });
}

function notificacaoCadastrosPendentes(cadastros) {
  if (!cadastros.length) return [];
  const maisRecente = cadastros.reduce((a, b) => (Date.parse(comFuso(b.recebido_em)) > Date.parse(comFuso(a.recebido_em)) ? b : a));
  const produto = maisRecente.produto?.nome ?? 'produto';
  return [{
    // Muda quando chega um envio novo, então a notificação volta a aparecer como não lida.
    id: `cadastro:${maisRecente.id}`,
    tipo: 'cadastro',
    titulo: 'Cadastros do leitor aguardando confirmação',
    descricao: cadastros.length === 1
      ? `Uma etiqueta de ${produto} foi lida e espera confirmação no Cadastro RFID.`
      : `${cadastros.length} etiquetas lidas esperam confirmação no Cadastro RFID. A última foi de ${produto}.`,
    data: comFuso(maisRecente.recebido_em),
    link: '/admin/cadastro-rfid',
  }];
}

/**
 * Monta a lista de notificações. Função pura: recebe os dados já buscados.
 * @param {{ pacotes: any[], produtos: any[], leitores: any[], usos: any[], cadastros: any[] }} dados
 * @param {{ perfil: string, idUsuario: number, agora?: Date }} contexto
 */
export function montarNotificacoes(dados, { perfil, idUsuario, agora = new Date(), todas = false }) {
  const gestao = GESTAO.includes(perfil);
  const hoje = diaBrasilia.format(agora);
  const validade = notificacoesValidade(dados.pacotes, hoje);

  const lista = [
    ...validade,
    ...(gestao ? notificacoesEstoqueBaixo(dados.produtos, dados.pacotes) : []),
    ...notificacoesLeitores(dados.leitores, dados.usos, agora, { gestao, idUsuario }),
    ...notificacaoCadastrosPendentes(dados.cadastros),
  ];

  lista.sort((a, b) =>
    PRIORIDADE[a.tipo] - PRIORIDADE[b.tipo]
    || (a.dias ?? 0) - (b.dias ?? 0)
    || Date.parse(b.data ?? 0) - Date.parse(a.data ?? 0)
    || a.id.localeCompare(b.id));

  return {
    total: lista.length,
    resumo: resumoValidade(validade),
    // O sino mostra as primeiras; a página de Alertas pede todas.
    notificacoes: todas ? lista : lista.slice(0, LIMITE_NOTIFICACOES),
  };
}

const TAMANHO_PAGINA = 500;
async function buscarTodos(montarConsulta, fonte) {
  const registros = [];
  for (;;) {
    const { data, error } = await montarConsulta().range(registros.length, registros.length + TAMANHO_PAGINA - 1);
    if (error) throw new Error(`Erro ao buscar ${fonte}: ${error.message}`);
    registros.push(...(data ?? []));
    if (!data || data.length < TAMANHO_PAGINA) return registros;
  }
}

async function buscar(consulta, fonte) {
  const { data, error } = await consulta;
  if (error) throw new Error(`Erro ao buscar ${fonte}: ${error.message}`);
  return data ?? [];
}

export async function buscarDadosNotificacoes(cliente = supabase) {
  const [pacotes, produtos, leitores, usos, cadastros] = await Promise.all([
    buscarTodos(() => cliente.from('pacote')
      .select('id_pacote, lote!inner ( id_lote, codigo_lote, data_validade, produto ( id_produto, nome ) )')
      .in('status', EM_ESTOQUE)
      .order('id_pacote', { ascending: true }), 'pacotes em estoque'),
    buscar(cliente.from('produto').select('id_produto, nome, estoque_minimo').gt('estoque_minimo', 0), 'produtos'),
    buscar(cliente.from('leitor_rfid').select('id_leitor, codigo_equipamento, localizacao, ultimo_sinal_em').eq('status', 'ATIVO'), 'leitores'),
    buscar(cliente.from('rfid_uso_leitor').select('id_uso, id_leitor, id_usuario, operador, iniciado_em').is('encerrado_em', null), 'leitores em uso'),
    buscar(cliente.from('cadastro_rfid_pendente').select('id, recebido_em, produto ( nome )')
      .not('id_leitor', 'is', null).order('recebido_em', { ascending: false }).limit(50), 'cadastros pendentes'),
  ]);
  return { pacotes, produtos, leitores, usos, cadastros };
}

export async function obterNotificacoes({ perfil, idUsuario, todas = false }) {
  return montarNotificacoes(await buscarDadosNotificacoes(), { perfil, idUsuario, todas });
}
