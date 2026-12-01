import supabase from '../config/supabase.js';
import { validadeIso } from '../services/cadastroRfidService.js';
import { buscarNomesDaAuditoria, obterSupervisao } from '../services/auditoriaService.js';

const CAMPOS = 'id_auditoria,id_usuario,perfil_usuario,acao,modulo,entidade,id_registro,metodo_http,rota,status_http,ip_origem,data_hora';
const PERFIS = ['Administrador', 'Gerente', 'Operador', 'Dispositivo RFID'];
const DIA_MS = 86_400_000;

const inteiroPositivo = (valor, maximo = Number.MAX_SAFE_INTEGER) =>
  typeof valor === 'string' && /^\d+$/.test(valor) && Number(valor) > 0 && Number(valor) <= maximo;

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

export const listarAuditoria = async (req, res) => {
  const { limite, antesDe, modulo, acao, perfil, resultado, dataInicio, dataFim, id_usuario } = req.query;
  const inicio = limiteData(dataInicio, false);
  const fim = limiteData(dataFim, true);
  if ((limite !== undefined && !inteiroPositivo(limite)) ||
      (antesDe !== undefined && !inteiroPositivo(antesDe)) ||
      (id_usuario !== undefined && !inteiroPositivo(id_usuario, 2147483647)) ||
      (perfil !== undefined && !PERFIS.includes(perfil)) ||
      (resultado !== undefined && !['sucesso', 'falha'].includes(resultado)) ||
      [modulo, acao].some(valor => valor !== undefined && (typeof valor !== 'string' || valor.length > 120)) ||
      (dataInicio !== undefined && !inicio) ||
      (dataFim !== undefined && !fim) ||
      (inicio && fim && (inicio > fim || (inicio === fim && validadeIso(dataFim))))) {
    return res.status(400).json({ erro: 'Informe filtros válidos e confira a ordem do período.' });
  }

  const tamanho = Math.min(Number(limite ?? 50), 100);
  const consultar = (campos) => {
    let consulta = supabase.from('auditoria_sistema').select(campos)
      .order('id_auditoria', { ascending: false }).limit(tamanho);
    if (modulo) consulta = consulta.eq('modulo', modulo);
    if (acao?.trim()) consulta = consulta.ilike('acao', '%' + acao.trim() + '%');
    if (perfil) consulta = consulta.eq('perfil_usuario', perfil);
    if (id_usuario) consulta = consulta.eq('id_usuario', Number(id_usuario));
    if (resultado === 'sucesso') consulta = consulta.gte('status_http', 200).lt('status_http', 300);
    if (resultado === 'falha') consulta = consulta.gte('status_http', 500).lt('status_http', 600);
    if (antesDe) consulta = consulta.lt('id_auditoria', Number(antesDe));
    if (inicio) consulta = consulta.gte('data_hora', inicio);
    if (fim) consulta = validadeIso(dataFim) ? consulta.lt('data_hora', fim) : consulta.lte('data_hora', fim);
    return consulta;
  };

  try {
    let resultado = await consultar(CAMPOS + ',detalhes');
    if (resultado.error?.code === '42703' || resultado.error?.code === 'PGRST204') {
      resultado = await consultar(CAMPOS);
    }
    if (resultado.error) throw resultado.error;
    const eventos = resultado.data ?? [];
    const nomes = await buscarNomesDaAuditoria(eventos.map(evento => evento.id_usuario));

    return res.json(eventos.map(evento => ({
      ...evento,
      nome_usuario: nomes.get(evento.id_usuario) ?? null,
      detalhes: evento.detalhes ?? null,
    })));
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
