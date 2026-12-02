import supabase from '../config/supabase.js';
import { validadeIso } from '../services/cadastroRfidService.js';
import { buscarNomesDaAuditoria, obterSupervisao } from '../services/auditoriaService.js';

const CAMPOS = 'id_auditoria,id_usuario,perfil_usuario,acao,modulo,entidade,id_registro,metodo_http,rota,status_http,ip_origem,data_hora';
const CAMPOS_LEITOR = ',id_leitor,id_uso_leitor';
const PERFIS = ['Administrador', 'Gerente', 'Operador', 'Dispositivo RFID'];
// O Gerente consulta a auditoria operacional. Contas e segurança ficam com o Administrador.
const MODULOS_RESTRITOS_GERENTE = ['Usuários', 'Segurança'];
const RESULTADOS = { sucesso: [200, 300], recusada: [401, 500], falha: [500, 600] };
const DIA_MS = 86_400_000;

const inteiroPositivo = (valor, maximo = Number.MAX_SAFE_INTEGER) =>
  typeof valor === 'string' && /^\d+$/.test(valor) && Number(valor) > 0 && Number(valor) <= maximo;
const textoCurto = (valor, limite = 120) => valor === undefined || (typeof valor === 'string' && valor.length <= limite);
// Curingas do ILIKE digitados pelo usuário são tratados como texto.
const escaparCuringas = (valor) => valor.replace(/[\\%_]/g, (caractere) => '\\' + caractere);

const limiteData = (valor, fim) => {
  if (valor === undefined) return null;
  if (validadeIso(valor)) {
    const inicio = new Date(valor + 'T00:00:00-03:00');
    return new Date(inicio.getTime() + (fim ? DIA_MS : 0)).toISOString();
  }
  // Mantém compatibilidade com consultas antigas que enviavam instantes ISO.
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(valor) && Number.isFinite(Date.parse(valor))) {
    return new Date(valor).toISOString();
  }
  return null;
};

/** Nome do equipamento e dados da associação vigente na época de cada evento. */
const buscarContextoLeitores = async (eventos) => {
  const idsLeitor = [...new Set(eventos.map(evento => evento.id_leitor).filter(Boolean))];
  const idsUso = [...new Set(eventos.map(evento => evento.id_uso_leitor).filter(Boolean))];
  const [leitores, usos] = await Promise.all([
    idsLeitor.length ? supabase.from('leitor_rfid').select('id_leitor,codigo_equipamento').in('id_leitor', idsLeitor) : { data: [] },
    idsUso.length ? supabase.from('rfid_uso_leitor').select('id_uso,operador,setor').in('id_uso', idsUso) : { data: [] },
  ]);
  return {
    leitores: new Map((leitores.data ?? []).map(leitor => [leitor.id_leitor, leitor.codigo_equipamento])),
    usos: new Map((usos.data ?? []).map(uso => [uso.id_uso, uso])),
  };
};

export const listarAuditoria = async (req, res) => {
  const {
    limite, antesDe, depoisDe, ordem = 'desc', modulo, acao, perfil, resultado, dataInicio, dataFim,
    id_usuario, id_leitor, setor,
  } = req.query;
  const inicio = limiteData(dataInicio, false);
  const fim = limiteData(dataFim, true);
  if ((limite !== undefined && !inteiroPositivo(limite)) ||
      (antesDe !== undefined && !inteiroPositivo(antesDe)) ||
      (depoisDe !== undefined && !inteiroPositivo(depoisDe)) ||
      !['asc', 'desc'].includes(ordem) ||
      (id_usuario !== undefined && !inteiroPositivo(id_usuario, 2147483647)) ||
      (id_leitor !== undefined && !inteiroPositivo(id_leitor, 2147483647)) ||
      (perfil !== undefined && !PERFIS.includes(perfil)) ||
      (resultado !== undefined && !Object.hasOwn(RESULTADOS, resultado)) ||
      ![modulo, acao].every(valor => textoCurto(valor)) || !textoCurto(setor, 80) ||
      (dataInicio !== undefined && !inicio) ||
      (dataFim !== undefined && !fim) ||
      (inicio && fim && (inicio > fim || (inicio === fim && validadeIso(dataFim))))) {
    return res.status(400).json({ erro: 'Informe filtros válidos e confira a ordem do período.' });
  }

  const gerente = req.usuario?.perfilAtual === 'Gerente';
  if (gerente && MODULOS_RESTRITOS_GERENTE.includes(modulo)) {
    return res.status(403).json({ erro: 'Este módulo da auditoria é exclusivo do Administrador.' });
  }

  const tamanho = Math.min(Number(limite ?? 50), 100);
  const crescente = ordem === 'asc';
  const consultar = (campos, comLeitor) => {
    let consulta = supabase.from('auditoria_sistema').select(campos)
      .order('id_auditoria', { ascending: crescente }).limit(tamanho);
    if (gerente) consulta = consulta.not('modulo', 'in', `(${MODULOS_RESTRITOS_GERENTE.map(m => `"${m}"`).join(',')})`);
    if (modulo) consulta = consulta.eq('modulo', modulo);
    if (acao?.trim()) consulta = consulta.ilike('acao', '%' + escaparCuringas(acao.trim()) + '%');
    if (perfil) consulta = consulta.eq('perfil_usuario', perfil);
    if (id_usuario) consulta = consulta.eq('id_usuario', Number(id_usuario));
    if (comLeitor && id_leitor) consulta = consulta.eq('id_leitor', Number(id_leitor));
    if (setor?.trim()) consulta = consulta.ilike('detalhes->>setor', '%' + escaparCuringas(setor.trim()) + '%');
    if (resultado) {
      const [minimo, maximo] = RESULTADOS[resultado];
      consulta = consulta.gte('status_http', minimo).lt('status_http', maximo);
    }
    if (antesDe) consulta = consulta.lt('id_auditoria', Number(antesDe));
    if (depoisDe) consulta = consulta.gt('id_auditoria', Number(depoisDe));
    if (inicio) consulta = consulta.gte('data_hora', inicio);
    if (fim) consulta = validadeIso(dataFim) ? consulta.lt('data_hora', fim) : consulta.lte('data_hora', fim);
    return consulta;
  };

  try {
    let resposta = await consultar(CAMPOS + ',detalhes' + CAMPOS_LEITOR, true);
    // Banco sem a migração de leitores: consulta as colunas antigas.
    if ((resposta.error?.code === '42703' || resposta.error?.code === 'PGRST204') && !id_leitor) {
      resposta = await consultar(CAMPOS + ',detalhes', false);
    }
    if (resposta.error?.code === '42703' || resposta.error?.code === 'PGRST204') {
      resposta = await consultar(CAMPOS, false);
    }
    if (resposta.error) throw resposta.error;
    const eventos = resposta.data ?? [];
    const [nomes, contexto] = await Promise.all([
      buscarNomesDaAuditoria(eventos.map(evento => evento.id_usuario)),
      buscarContextoLeitores(eventos),
    ]);

    return res.json(eventos.map(evento => {
      const uso = contexto.usos.get(evento.id_uso_leitor);
      return {
        ...evento,
        nome_usuario: nomes.get(evento.id_usuario) ?? null,
        detalhes: evento.detalhes ?? null,
        id_leitor: evento.id_leitor ?? null,
        id_uso_leitor: evento.id_uso_leitor ?? null,
        codigo_equipamento: contexto.leitores.get(evento.id_leitor) ?? evento.detalhes?.codigo_equipamento ?? null,
        operador_leitor: uso?.operador ?? evento.detalhes?.operador ?? null,
        setor_leitor: uso?.setor ?? evento.detalhes?.setor ?? null,
      };
    }));
  } catch (error) {
    console.error('[Auditoria] Erro ao consultar eventos:', error.message);
    return res.status(500).json({ erro: 'Não foi possível carregar a auditoria.' });
  }
};

export const consultarSupervisao = async (req, res) => {
  const dias = req.query.dias ?? '7';
  if (!['7', '30', '90'].includes(dias)) {
    return res.status(400).json({ erro: 'Selecione um período de 7, 30 ou 90 dias.' });
  }
  try {
    return res.json(await obterSupervisao(Number(dias)));
  } catch (error) {
    console.error('[Supervisão] Erro ao consultar os indicadores:', error.message);
    return res.status(500).json({ erro: 'Não foi possível carregar a supervisão administrativa.' });
  }
};
