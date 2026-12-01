import bcrypt from 'bcrypt';
import {
  listarUsuarios, buscarUsuarioPorId, buscarSenhaUsuarioPorId, atualizarUsuario,
  deletarUsuario, buscarUsuarioPorEmail, inserirUsuario, definirUsuarioAtivo,
  redefinirSenhaUsuario, atualizarSenhaPropria,
} from '../models/usuarioModel.js';

const responderErroAdmin = (res, error) => {
  const mensagem = error.message || 'Não foi possível concluir a operação.';
  if (/não encontrado/i.test(mensagem)) return res.status(404).json({ erro: mensagem });
  if (/último Administrador|própria conta|relatório\(s\) vinculado|movimentaç(?:ão|ões).*vinculada/i.test(mensagem)) {
    return res.status(409).json({ erro: mensagem });
  }
  if (/já está cadastrado/i.test(mensagem)) return res.status(409).json({ erro: mensagem });
  console.error('[usuarioController] Operação administrativa falhou:', mensagem);
  return res.status(500).json({ erro: 'Não foi possível concluir a operação no momento.' });
};

export const listar = async (_req, res) => {
  try {
    return res.status(200).json(await listarUsuarios());
  } catch (error) {
    console.error('[usuarioController] Falha ao listar usuários:', error.message);
    return res.status(500).json({ erro: 'Não foi possível carregar os usuários.' });
  }
};

export const buscar = async (req, res) => {
  try {
    const data = await buscarUsuarioPorId(req.params.id);
    if (!data) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    return res.status(200).json(data);
  } catch (error) {
    return responderErroAdmin(res, error);
  }
};

export const criar = async (req, res) => {
  try {
    const nome = typeof req.body.nome === 'string' ? req.body.nome.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const senha = typeof req.body.senha === 'string' ? req.body.senha : '';
    const idPerfil = Number(req.body.id_perfil);

    if (!nome || !email || !senha || req.body.id_perfil === undefined) {
      return res.status(400).json({ erro: 'Nome, e-mail, senha e função são obrigatórios.' });
    }
    if (nome.length < 2) return res.status(400).json({ erro: 'Informe um nome com pelo menos 2 caracteres.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: 'Informe um endereço de e-mail válido.' });
    if (senha.length < 8) return res.status(400).json({ erro: 'A senha deve ter pelo menos 8 caracteres.' });
    if (!Number.isInteger(idPerfil) || ![1, 2, 3].includes(idPerfil)) return res.status(400).json({ erro: 'A função selecionada é inválida.' });

    const existente = await buscarUsuarioPorEmail(email);
    if (existente) return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });

    const senhaCriptografada = await bcrypt.hash(senha, 10);
    const data = await inserirUsuario({ nome, email, senha: senhaCriptografada, id_perfil: idPerfil });
    const { senha: _senha, ...usuarioSemSenha } = data;
    return res.status(201).json(usuarioSemSenha);
  } catch (error) {
    return responderErroAdmin(res, error);
  }
};

export const atualizar = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const nome = typeof req.body.nome === 'string' ? req.body.nome.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const idPerfil = Number(req.body.id_perfil);

    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erro: 'Identificador inválido.' });
    if (nome.length < 2) return res.status(400).json({ erro: 'Informe um nome com pelo menos 2 caracteres.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ erro: 'Informe um endereço de e-mail válido.' });
    if (!Number.isInteger(idPerfil) || ![1, 2, 3].includes(idPerfil)) return res.status(400).json({ erro: 'A função selecionada é inválida.' });

    const existente = await buscarUsuarioPorEmail(email);
    if (existente && Number(existente.id_usuario) !== id) {
      return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
    }

    const data = await atualizarUsuario(id, { nome, email, id_perfil: idPerfil });
    return res.status(200).json(data);
  } catch (error) {
    return responderErroAdmin(res, error);
  }
};

export const alterarStatus = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0 || typeof req.body.ativo !== 'boolean') {
      return res.status(400).json({ erro: 'Identificador ou status inválido.' });
    }
    if (id === Number(req.usuario.id_usuario) && req.body.ativo === false) {
      return res.status(409).json({ erro: 'Você não pode desativar sua própria conta.' });
    }
    const data = await definirUsuarioAtivo(id, req.body.ativo, req.usuario.id_usuario);
    return res.status(200).json(data);
  } catch (error) {
    return responderErroAdmin(res, error);
  }
};

export const redefinirSenhaAdmin = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const senha = typeof req.body.senha === 'string' ? req.body.senha : '';
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erro: 'Identificador inválido.' });
    if (senha.length < 8) return res.status(400).json({ erro: 'A senha deve ter pelo menos 8 caracteres.' });
    const senhaHash = await bcrypt.hash(senha, 10);
    await redefinirSenhaUsuario(id, senhaHash);
    return res.status(200).json({ mensagem: 'Senha redefinida com sucesso.' });
  } catch (error) {
    return responderErroAdmin(res, error);
  }
};

export const deletar = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erro: 'Identificador inválido.' });
    if (id === Number(req.usuario.id_usuario)) return res.status(409).json({ erro: 'Você não pode excluir sua própria conta.' });
    await deletarUsuario(id, req.usuario.id_usuario);
    return res.status(204).send();
  } catch (error) {
    return responderErroAdmin(res, error);
  }
};

export const alterarSenha = async (req, res) => {
  try {
    const id = req.params.id;
    const { senhaAtual, novaSenha } = req.body;
    if (Number(id) !== Number(req.usuario.id_usuario)) {
      return res.status(403).json({ erro: 'Você só pode alterar sua própria senha.' });
    }
    if (!senhaAtual || !novaSenha) return res.status(400).json({ erro: 'A senha atual e a nova senha são obrigatórias.' });
    if (String(novaSenha).length < 8) return res.status(400).json({ erro: 'A nova senha deve ter pelo menos 8 caracteres.' });

    const authData = await buscarSenhaUsuarioPorId(id);
    if (!authData) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const senhaCorreta = await bcrypt.compare(senhaAtual, authData.senha);
    if (!senhaCorreta) return res.status(401).json({ erro: 'A senha atual está incorreta.' });

    const novaSenhaCriptografada = await bcrypt.hash(novaSenha, 10);
    await atualizarSenhaPropria(id, novaSenhaCriptografada);
    return res.status(200).json({ mensagem: 'Senha alterada com sucesso.' });
  } catch (error) {
    console.error('[usuarioController] Falha ao alterar senha:', error.message);
    return res.status(500).json({ erro: 'Não foi possível alterar a senha no momento.' });
  }
};
