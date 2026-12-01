import supabase from '../config/supabase.js';

const exigirSucesso = (error, operacao) => {
  if (error) throw new Error(`Erro ao ${operacao}: ${error.message}`);
};

const USUARIO_COM_PERFIL = 'id_usuario, nome, email, senha, id_perfil, ativo, perfil:perfil!fk_usuario_perfil(nome, descricao)';

export const buscarPerfilPorNome = async (nome) => {
  const { data, error } = await supabase.from('perfil').select('id_perfil, nome').eq('nome', nome).maybeSingle();
  exigirSucesso(error, 'buscar perfil por nome');
  return data;
};

export const buscarUsuarioPorEmail = async (email) => {
  const { data, error } = await supabase.from('usuario').select(USUARIO_COM_PERFIL).eq('email', email).maybeSingle();
  exigirSucesso(error, 'buscar usuário por e-mail');
  return data;
};

export const inserirUsuario = async (dadosUsuario) => {
  const { data, error } = await supabase.from('usuario').insert({
    nome: dadosUsuario.nome,
    email: dadosUsuario.email,
    senha: dadosUsuario.senha,
    id_perfil: dadosUsuario.id_perfil,
  }).select('id_usuario, nome, email, senha, id_perfil, ativo').single();
  exigirSucesso(error, 'cadastrar usuário');
  return data;
};

export const listarUsuarios = async () => {
  const { data, error } = await supabase.from('usuario')
    .select('id_usuario, nome, email, id_perfil, ativo, perfil:perfil!fk_usuario_perfil(nome)')
    .order('nome', { ascending: true });
  exigirSucesso(error, 'listar usuários');
  return data ?? [];
};

export const buscarUsuarioPorId = async (id) => {
  const { data, error } = await supabase.from('usuario')
    .select('id_usuario, nome, email, id_perfil, ativo, perfil:perfil!fk_usuario_perfil(nome, descricao)')
    .eq('id_usuario', id).maybeSingle();
  exigirSucesso(error, 'buscar usuário por ID');
  return data;
};

export const buscarSenhaUsuarioPorId = async (id) => {
  const { data, error } = await supabase.from('usuario').select('senha').eq('id_usuario', id).maybeSingle();
  exigirSucesso(error, 'buscar senha do usuário');
  return data;
};

export const atualizarUsuario = async (id, dados) => {
  const { data, error } = await supabase.rpc('usuario_admin_atualizar', {
    p_id_usuario: Number(id),
    p_nome: dados.nome,
    p_email: dados.email,
    p_id_perfil: Number(dados.id_perfil),
  });
  exigirSucesso(error, 'atualizar usuário');
  return data;
};

export const definirUsuarioAtivo = async (id, ativo, idExecutor) => {
  const { data, error } = await supabase.rpc('usuario_admin_definir_ativo', {
    p_id_usuario: Number(id),
    p_ativo: Boolean(ativo),
    p_id_executor: Number(idExecutor),
  });
  exigirSucesso(error, 'alterar status do usuário');
  return data;
};

export const redefinirSenhaUsuario = async (id, senhaHash) => {
  const { data, error } = await supabase.rpc('usuario_admin_redefinir_senha', {
    p_id_usuario: Number(id),
    p_senha_hash: senhaHash,
  });
  exigirSucesso(error, 'redefinir senha do usuário');
  return data;
};

export const atualizarSenhaPropria = async (id, senhaHash) => {
  const { data, error } = await supabase.from('usuario').update({ senha: senhaHash })
    .eq('id_usuario', id).select('id_usuario').maybeSingle();
  exigirSucesso(error, 'alterar a própria senha');
  if (!data) throw new Error('Usuário não encontrado.');
  return data;
};

export const deletarUsuario = async (id, idExecutor) => {
  const { count: totalMovimentacoes, error: erroMovimentacoes } = await supabase
    .from('movimentacao_estoque')
    .select('id_movimentacao', { count: 'exact', head: true })
    .eq('id_usuario', id);
  exigirSucesso(erroMovimentacoes, 'verificar movimentações vinculadas');
  if (totalMovimentacoes > 0) {
    throw new Error(`Não é possível excluir este usuário: existem ${totalMovimentacoes} movimentação(ões) de estoque vinculada(s). Desative a conta para preservar o histórico.`);
  }

  const { count, error: countError } = await supabase.from('relatorio')
    .select('id_relatorio', { count: 'exact', head: true }).eq('id_usuario', id);
  exigirSucesso(countError, 'verificar relatórios vinculados');
  if (count > 0) {
    throw new Error(`Não é possível excluir o usuário: há ${count} relatório(s) vinculado(s). Desative a conta para preservar o histórico.`);
  }

  const { data, error } = await supabase.rpc('usuario_admin_excluir', {
    p_id_usuario: Number(id),
    p_id_executor: Number(idExecutor),
  });
  exigirSucesso(error, 'excluir usuário');
  return data;
};
