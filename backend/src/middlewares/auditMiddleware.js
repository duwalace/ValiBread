import supabase from '../config/supabase.js';

// Campos aceitos em res.locals.auditoria. Nada do corpo da requisição é gravado sem passar por aqui.
const CAMPOS_DETALHES = [
  'operacao', 'resultado', 'motivo', 'epc', 'id_rfid', 'id_pacote', 'produto',
  'operador', 'setor', 'repetida', 'codigo_equipamento',
];

const montarDetalhes = (contexto) => {
  if (!contexto) return null;
  const detalhes = {};
  for (const campo of CAMPOS_DETALHES) {
    const valor = contexto[campo];
    if (valor === undefined || valor === null || valor === '') continue;
    detalhes[campo] = typeof valor === 'string' ? valor.slice(0, 200) : valor;
  }
  return Object.keys(detalhes).length ? detalhes : null;
};

const inteiroOuNulo = (valor) => {
  const numero = Number(valor);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
};

/**
 * Registra operações autenticadas e eventos autorizados do dispositivo RFID,
 * incluindo falhas de servidor nas rotas instrumentadas.
 * Com `registrarRecusas`, também registra respostas 4xx (exceto 400 de formato),
 * para mostrar tentativas negadas de um leitor na auditoria.
 * Não armazena corpo, senha, tokens ou dados pessoais enviados nos formulários.
 */
export const registrarAuditoria = ({
  modulo, acao, entidade, idRegistro, origemSistema = false, ignorar, registrarRecusas = false,
} = {}) => {
  return (req, res, next) => {
    res.once('finish', () => {
      const sucesso = res.statusCode >= 200 && res.statusCode < 300;
      const falhaServidor = res.statusCode >= 500 && res.statusCode < 600;
      const recusa = registrarRecusas && res.statusCode > 400 && res.statusCode < 500;
      if (!sucesso && !falhaServidor && !recusa) return;
      if (!req.usuario?.id_usuario && !origemSistema) return;
      if (sucesso && ignorar?.(req, res)) return;

      const contexto = res.locals?.auditoria;
      const detalhes = montarDetalhes(contexto);
      const registro = {
        id_usuario: req.usuario?.id_usuario
          ? Number(req.usuario.id_usuario)
          : inteiroOuNulo(contexto?.id_usuario),
        perfil_usuario: req.usuario?.nome_perfil ?? (origemSistema ? 'Dispositivo RFID' : null),
        acao: acao || req.method,
        modulo: modulo || 'Sistema',
        entidade: entidade || null,
        id_registro: falhaServidor ? null : typeof idRegistro === 'function'
          ? String(idRegistro(req) ?? '').slice(0, 120) || null
          : idRegistro ? String(req.params?.[idRegistro] ?? '').slice(0, 120) || null : null,
        metodo_http: req.method,
        rota: (req.originalUrl || req.path).split('?')[0].slice(0, 500),
        status_http: res.statusCode,
        ip_origem: req.ip || null,
        user_agent: req.get('user-agent')?.slice(0, 500) || null,
      };
      if (detalhes) registro.detalhes = detalhes;
      if (req.leitorRfid?.id) {
        registro.id_leitor = inteiroOuNulo(req.leitorRfid.id);
        registro.id_uso_leitor = inteiroOuNulo(contexto?.id_uso_leitor);
      }

      // A auditoria não deve derrubar uma operação de estoque já concluída.
      // Falhas ficam visíveis no log do backend para investigação.
      supabase.from('auditoria_sistema').insert(registro).then(({ error }) => {
        if (error) console.error('[Auditoria] Falha ao registrar evento:', error.message);
      }).catch((error) => {
        console.error('[Auditoria] Falha inesperada:', error.message);
      });
    });

    next();
  };
};
