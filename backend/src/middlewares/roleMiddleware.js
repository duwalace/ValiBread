import { buscarUsuarioPorId } from '../models/usuarioModel.js';

/**
 * Autoriza a requisição com base no perfil atual salvo no banco.
 * Não confia apenas no nome_perfil presente no JWT, pois o usuário
 * pode ter sido rebaixado depois da emissão do token.
 */
export const autorizarPerfis = (...perfisPermitidos) => async (req, res, next) => {
  const idUsuario = req.usuario?.id_usuario;

  if (!idUsuario) {
    return res.status(401).json({ erro: 'Usuário não autenticado.' });
  }

  try {
    const usuarioAtual = await buscarUsuarioPorId(idUsuario);

    if (!usuarioAtual || usuarioAtual.ativo === false) {
      return res.status(401).json({ erro: 'Usuário da sessão não existe mais ou está inativo.' });
    }

    const nomePerfilAtual = usuarioAtual.perfil?.nome;

    if (!perfisPermitidos.includes(nomePerfilAtual)) {
      return res.status(403).json({
        erro: 'Acesso negado. Você não possui permissão para esta operação.',
      });
    }

    req.usuario.perfilAtual = nomePerfilAtual;
    return next();
  } catch (error) {
    console.error('[roleMiddleware] Falha ao validar permissões:', error.message);
    return res.status(503).json({
      erro: 'Não foi possível validar suas permissões no momento.',
    });
  }
};
