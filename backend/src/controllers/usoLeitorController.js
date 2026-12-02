import supabase from '../config/supabase.js';
import { idRfidValido } from '../services/acessoRfid.js';
import { obterStatusErroRfid } from '../services/dispositivoService.js';

const GESTAO = ['Administrador', 'Gerente'];
const PAGINA_HISTORICO = 30;
const CAMPOS_USO = 'id_uso,id_leitor,id_usuario,operador,setor,iniciado_em,encerrado_em,'
  + 'id_responsavel_associacao,responsavel_associacao,id_responsavel_encerramento,responsavel_encerramento';

const responderFalha = (res, error) => {
  const status = obterStatusErroRfid(error);
  if (status !== 500) return res.status(status).json({ erro: error.message });
  console.error('[RFID] Falha na associação do leitor:', error.code ?? 'indisponível');
  return res.status(500).json({ erro: 'Não foi possível registrar a associação do leitor.' });
};

const perfilDaSessao = (req) => req.usuario.perfilAtual ?? req.usuario.nome_perfil;

export const listarUsosAtivos = async (req, res) => {
  const { data, error } = await supabase.from('rfid_uso_leitor')
    .select('id_uso,id_leitor,id_usuario,operador,setor,iniciado_em')
    .is('encerrado_em', null).order('id_leitor');
  if (error) return res.status(500).json({ erro: 'Não foi possível consultar o uso dos leitores.' });

  const gestao = GESTAO.includes(perfilDaSessao(req));
  return res.json(data.map(({ id_usuario, operador, setor, ...uso }) => {
    const meuUso = id_usuario === req.usuario.id_usuario;
    return {
      ...uso, em_meu_nome: meuUso,
      operador: gestao || meuUso ? operador : null,
      setor: gestao || meuUso ? setor : null,
    };
  }));
};

/**
 * POST /api/rfid/leitor/:id/uso  { id_usuario, setor }
 * Administrador ou Gerente associa o leitor a um funcionário ativo.
 * O banco valida o escopo do gerente, o funcionário e a associação única por leitor.
 */
export const iniciarUso = async (req, res) => {
  const setor = typeof req.body?.setor === 'string' ? req.body.setor.trim() : '';
  const funcionario = req.body?.id_usuario ?? req.usuario.id_usuario;
  if (!idRfidValido(req.params.id) || !idRfidValido(funcionario) || !setor || setor.length > 80) {
    return res.status(400).json({ erro: 'Informe o leitor, o funcionário e um setor de até 80 caracteres.' });
  }
  const { data, error } = await supabase.rpc('rfid_iniciar_uso_leitor', {
    p_id_leitor: Number(req.params.id), p_usuario: Number(funcionario), p_setor: setor,
    p_responsavel: req.usuario.id_usuario,
  });
  if (error) return responderFalha(res, error);
  return res.json({ id_uso: data });
};

export const encerrarUso = async (req, res) => {
  const { id, idUso } = req.params;
  if (![id, idUso].every(idRfidValido)) {
    return res.status(400).json({ erro: 'Informe um leitor e um registro de uso válidos.' });
  }
  const { error } = await supabase.rpc('rfid_encerrar_uso_leitor', {
    p_id_leitor: Number(id), p_id_uso: Number(idUso), p_usuario: req.usuario.id_usuario,
  });
  if (error) return responderFalha(res, error);
  return res.sendStatus(204);
};

/** GET /api/rfid/leitor/:id/usos?offset=0 — histórico de associações (gestão). */
export const listarHistoricoUso = async (req, res) => {
  const offset = Number(req.query.offset ?? 0);
  if (!idRfidValido(req.params.id) || !Number.isSafeInteger(offset) || offset < 0 || offset > 2147483000) {
    return res.status(400).json({ erro: 'Leitor ou posição inválidos.' });
  }
  const { data, error } = await supabase.from('rfid_uso_leitor').select(CAMPOS_USO)
    .eq('id_leitor', Number(req.params.id)).order('iniciado_em', { ascending: false })
    .range(offset, offset + PAGINA_HISTORICO);
  if (error) return res.status(500).json({ erro: 'Não foi possível consultar o histórico de uso.' });
  return res.json({ usos: data.slice(0, PAGINA_HISTORICO), tem_mais: data.length > PAGINA_HISTORICO });
};

/**
 * GET /api/rfid/funcionarios-associaveis
 * Administrador: todos os funcionários ativos. Gerente: operadores ativos e a própria conta.
 */
export const listarFuncionariosAssociaveis = async (req, res) => {
  const { data, error } = await supabase.from('usuario')
    .select('id_usuario,nome,perfil!fk_usuario_perfil!inner(nome)')
    .eq('ativo', true).in('perfil.nome', ['Administrador', 'Gerente', 'Operador']).order('nome');
  if (error) return res.status(500).json({ erro: 'Não foi possível consultar os funcionários.' });
  const gerente = perfilDaSessao(req) === 'Gerente';
  return res.json(data
    .filter((pessoa) => !gerente || pessoa.perfil?.nome === 'Operador' || pessoa.id_usuario === req.usuario.id_usuario)
    .map((pessoa) => ({ id_usuario: pessoa.id_usuario, nome: pessoa.nome, perfil: pessoa.perfil?.nome ?? null })));
};
