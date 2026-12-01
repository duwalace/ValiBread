import supabase from '../config/supabase.js';

/**
 * Registra operações autenticadas e eventos autorizados do dispositivo RFID,
 * incluindo falhas de servidor nas rotas instrumentadas.
 * Não armazena corpo, senha, tokens ou dados pessoais enviados nos formulários.
 */
export const registrarAuditoria = ({ modulo, acao, entidade, idRegistro, origemSistema = false, ignorar } = {}) => {
  return (req, res, next) => {
    res.once('finish', () => {
      const sucesso = res.statusCode >= 200 && res.statusCode < 300;
      const falhaServidor = res.statusCode >= 500 && res.statusCode < 600;
      if (!sucesso && !falhaServidor) return;
      if (!req.usuario?.id_usuario && !origemSistema) return;
      if (sucesso && ignorar?.(req)) return;

      const registro = {
        id_usuario: req.usuario?.id_usuario ? Number(req.usuario.id_usuario) : null,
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
