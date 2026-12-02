import supabase from '../config/supabase.js';
import { listarLeitores } from '../models/rfidModel.js';
import { leitorComSinalRecente, LIMITE_SINAL_LEITOR_SEGUNDOS } from './sinalLeitorService.js';

const DIA_MS = 86_400_000;
const PAGINA = 500;

const ACOES_CRITICAS = [
  'Retorno ao estoque', 'Exclusão de produto', 'Exclusão de lote',
  'Exclusão de pacote', 'Exclusão de etiqueta', 'Exclusão de alerta',
  'Cadastro de usuário', 'Edição de usuário', 'Alteração do status do usuário',
  'Exclusão de usuário', 'Redefinição administrativa de senha',
];

export const buscarNomesDaAuditoria = async ids => {
  const nomes = new Map();
  const unicos = [...new Set(ids.filter(id => id != null))];
  for (let posicao = 0; posicao < unicos.length; posicao += PAGINA) {
    const { data, error } = await supabase.from('usuario').select('id_usuario,nome')
      .in('id_usuario', unicos.slice(posicao, posicao + PAGINA));
    if (error) throw error;
    for (const usuario of data ?? []) nomes.set(usuario.id_usuario, usuario.nome);
  }
  return nomes;
};

const consultarPaginas = async criarConsulta => {
  const registros = [];
  let antesDe;
  for (;;) {
    let consulta = criarConsulta().order('id_auditoria', { ascending: false }).limit(PAGINA);
    if (antesDe !== undefined) consulta = consulta.lt('id_auditoria', antesDe);
    const { data, error } = await consulta;
    if (error) throw error;
    registros.push(...data);
    if (data.length < PAGINA) return registros;
    antesDe = data[data.length - 1].id_auditoria;
  }
};

export const obterSupervisao = async (dias, agora = new Date()) => {
  const inicio = new Date(agora.getTime() - dias * DIA_MS).toISOString();
  const fim = agora.toISOString();
  const periodo = consulta => consulta.gte('data_hora', inicio).lte('data_hora', fim);
  const sucesso = consulta => consulta.gte('status_http', 200).lt('status_http', 300);
  const [atividade, falhas, respostaCriticas, respostaGerentes, leitores] = await Promise.all([
    consultarPaginas(() => sucesso(periodo(supabase.from('auditoria_sistema')
      .select('id_auditoria,id_usuario,data_hora').eq('perfil_usuario', 'Gerente')))),
    consultarPaginas(() => periodo(supabase.from('auditoria_sistema').select('id_auditoria,modulo,acao,data_hora'))
      .gte('status_http', 500).lt('status_http', 600)),
    sucesso(periodo(supabase.from('auditoria_sistema')
      .select('id_auditoria,id_usuario,perfil_usuario,acao,modulo,entidade,id_registro,data_hora', { count: 'exact' })
      .in('acao', ACOES_CRITICAS)))
      .order('id_auditoria', { ascending: false }).limit(12),
    supabase.from('usuario').select('id_usuario,nome,perfil!fk_usuario_perfil!inner(nome)')
      .eq('perfil.nome', 'Gerente').eq('ativo', true).order('nome'),
    listarLeitores(),
  ]);
  if (respostaCriticas.error) throw respostaCriticas.error;
  if (respostaGerentes.error) throw respostaGerentes.error;

  const criticas = respostaCriticas.data ?? [];
  const gerentesAtivos = respostaGerentes.data ?? [];
  const nomes = await buscarNomesDaAuditoria([...atividade, ...criticas].map(evento => evento.id_usuario));

  const gerentes = new Map(gerentesAtivos.map(gerente => [gerente.id_usuario, {
    id_usuario: gerente.id_usuario, nome: gerente.nome, gerente_ativo: true, eventos: 0, ultima_atividade: null,
  }]));
  for (const evento of atividade) {
    if (evento.id_usuario == null) continue;
    const gerente = gerentes.get(evento.id_usuario) ?? {
      id_usuario: evento.id_usuario, nome: nomes.get(evento.id_usuario) ?? null,
      gerente_ativo: false, eventos: 0, ultima_atividade: null,
    };
    gerente.eventos++;
    if (!gerente.ultima_atividade || evento.data_hora > gerente.ultima_atividade) {
      gerente.ultima_atividade = evento.data_hora;
    }
    gerentes.set(evento.id_usuario, gerente);
  }

  const falhasPorOperacao = new Map();
  for (const falha of falhas) {
    const chave = JSON.stringify([falha.modulo, falha.acao]);
    const grupo = falhasPorOperacao.get(chave) ?? {
      modulo: falha.modulo, acao: falha.acao, total: 0, ultima: falha.data_hora,
    };
    grupo.total++;
    if (falha.data_hora > grupo.ultima) grupo.ultima = falha.data_hora;
    falhasPorOperacao.set(chave, grupo);
  }

  const equipamentos = leitores.filter(leitor => leitor.status !== 'DESCARTADO').map(leitor => ({
    id_leitor: leitor.id_leitor,
    codigo_equipamento: leitor.codigo_equipamento,
    localizacao: leitor.localizacao,
    status: leitor.status,
    ultimo_sinal_em: leitor.ultimo_sinal_em ?? null,
    online: leitorComSinalRecente(leitor.ultimo_sinal_em, agora.getTime()),
  }));

  return {
    inicio, fim, limite_offline_segundos: LIMITE_SINAL_LEITOR_SEGUNDOS,
    totais: {
      gerentes_ativos: gerentesAtivos.length,
      gerentes_ativos_com_eventos: gerentesAtivos.filter(gerente => gerentes.get(gerente.id_usuario).eventos > 0).length,
      operacoes_criticas: respostaCriticas.count ?? 0,
      falhas_registradas: falhas.length,
      leitores_ativos_sem_sinal: equipamentos.filter(leitor => leitor.status === 'ATIVO' && !leitor.online).length,
    },
    gerentes: [...gerentes.values()].sort((a, b) => b.eventos - a.eventos),
    operacoes_criticas: criticas.map(evento => ({ ...evento, nome_usuario: nomes.get(evento.id_usuario) ?? null })),
    falhas_por_operacao: [...falhasPorOperacao.values()].sort((a, b) => b.total - a.total).slice(0, 12),
    leitores: equipamentos,
  };
};
