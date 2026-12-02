import { createHash, randomBytes } from 'node:crypto';
import supabase from '../config/supabase.js';
import { listarLeitores, buscarLeitorPorId, criarLeitor, atualizarLeitor } from '../models/rfidModel.js';
import { idRfidValido } from '../services/acessoRfid.js';
import { contextoRequisicao } from '../services/dispositivoService.js';
import { leitorComSinalRecente, LIMITE_SINAL_LEITOR_SEGUNDOS } from '../services/sinalLeitorService.js';

const STATUS_VALIDOS = ['ATIVO', 'INATIVO', 'MANUTENÇÃO'];
const TIPOS_OPERACAO_VALIDOS = ['Entrada', 'Saída', 'Transferência'];
// Identificação curta, legível no LCD e nas telas: ESP32-01, ESP32-02...
const CODIGO_EQUIPAMENTO = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

const normalizarCodigo = (valor) => typeof valor === 'string' ? valor.trim().toUpperCase() : '';
const textoLocalizacao = (valor) => typeof valor === 'string' ? valor.trim() : '';

const responderErroBanco = (res, error, mensagem) => {
  if (error?.code === '23505') return res.status(409).json({ erro: 'Já existe um leitor com esse código de equipamento.' });
  console.error('[Leitores RFID]', error?.code ?? error?.message ?? 'indisponível');
  return res.status(500).json({ erro: mensagem });
};

const validarDados = (dados, criando) => {
  const saida = {};
  if (criando || dados.codigo_equipamento !== undefined) {
    const codigo = normalizarCodigo(dados.codigo_equipamento);
    if (!CODIGO_EQUIPAMENTO.test(codigo)) return { erro: 'Use um código como ESP32-01 (letras, números, - ou _; até 40 caracteres).' };
    saida.codigo_equipamento = codigo;
  }
  if (criando || dados.localizacao !== undefined) {
    const localizacao = textoLocalizacao(dados.localizacao);
    if (!localizacao || localizacao.length > 120) return { erro: 'Informe a localização ou o setor de referência (até 120 caracteres).' };
    saida.localizacao = localizacao;
  }
  if (dados.status !== undefined) {
    if (!STATUS_VALIDOS.includes(dados.status)) return { erro: `Status inválido. Use: ${STATUS_VALIDOS.join(', ')}` };
    saida.status = dados.status;
  }
  if (dados.tipo_operacao !== undefined) {
    if (!TIPOS_OPERACAO_VALIDOS.includes(dados.tipo_operacao)) {
      return { erro: `tipo_operacao inválido. Use: ${TIPOS_OPERACAO_VALIDOS.join(', ')}` };
    }
    saida.tipo_operacao = dados.tipo_operacao;
  }
  return { dados: saida };
};

export const listar = async (req, res) => {
  try {
    const data = await listarLeitores();
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ erro: error.message });
  }
};

export const buscar = async (req, res) => {
  try {
    if (!idRfidValido(req.params.id)) return res.status(400).json({ erro: 'ID do leitor inválido.' });
    const data = await buscarLeitorPorId(req.params.id);
    if (!data) return res.status(404).json({ erro: 'Leitor não encontrado.' });
    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ erro: error.message });
  }
};

export const criar = async (req, res) => {
  const { dados, erro } = validarDados(req.body ?? {}, true);
  if (erro) return res.status(400).json({ erro });
  try {
    const data = await criarLeitor({ status: 'ATIVO', tipo_operacao: 'Entrada', ...dados });
    return res.status(201).json(data);
  } catch (error) {
    if (/duplicate|23505|unique/i.test(error.message)) {
      return res.status(409).json({ erro: 'Já existe um leitor com esse código de equipamento.' });
    }
    return res.status(400).json({ erro: error.message });
  }
};

export const atualizar = async (req, res) => {
  if (!idRfidValido(req.params.id)) return res.status(400).json({ erro: 'ID do leitor inválido.' });
  const { dados, erro } = validarDados(req.body ?? {}, false);
  if (erro) return res.status(400).json({ erro });
  if (!Object.keys(dados).length) return res.status(400).json({ erro: 'Informe os dados a alterar.' });
  try {
    const data = await atualizarLeitor(req.params.id, dados);
    return res.status(200).json(data);
  } catch (error) {
    if (/duplicate|23505|unique/i.test(error.message)) {
      return res.status(409).json({ erro: 'Já existe um leitor com esse código de equipamento.' });
    }
    return res.status(400).json({ erro: error.message });
  }
};

export const atualizarStatusLeitor = async (req, res) => {
  try {
    if (!idRfidValido(req.params.id)) return res.status(400).json({ erro: 'ID do leitor inválido.' });
    const leitorAtual = await buscarLeitorPorId(req.params.id);
    if (!leitorAtual) return res.status(404).json({ erro: 'Leitor não encontrado.' });

    // Se body tiver status explícito, usa; se não, alterna ATIVO↔INATIVO
    const novoStatus = req.body?.status
      ? req.body.status
      : leitorAtual.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';

    if (!STATUS_VALIDOS.includes(novoStatus)) {
      return res.status(400).json({ erro: `Status inválido. Use: ${STATUS_VALIDOS.join(', ')}` });
    }
    const data = await atualizarLeitor(req.params.id, { status: novoStatus });
    return res.status(200).json(data);
  } catch (error) {
    return res.status(400).json({ erro: error.message });
  }
};

/**
 * GET /api/rfid/leitores/gestao
 * Status administrativo (ATIVO/INATIVO/MANUTENÇÃO) separado do status de conexão (online/offline),
 * situação da credencial, autorização de exclusão e associação vigente.
 * A chave nunca sai do banco: só o fato de existir uma credencial.
 */
export const listarGestao = async (req, res) => {
  // Leitores descartados ficam fora da lista, salvo quando pedidos.
  let consultaLeitores = supabase.from('leitor_rfid').select('id_leitor,codigo_equipamento,localizacao,status,tipo_operacao,ultimo_sinal_em');
  if (req.query.incluir_descartados !== 'true') consultaLeitores = consultaLeitores.neq('status', 'DESCARTADO');
  const [leitores, credenciais, usos] = await Promise.all([
    consultaLeitores.order('id_leitor'),
    supabase.from('rfid_dispositivo_credencial').select('id_leitor,chave_sha256,permite_exclusao'),
    supabase.from('rfid_uso_leitor')
      .select('id_uso,id_leitor,id_usuario,operador,setor,iniciado_em,responsavel_associacao')
      .is('encerrado_em', null),
  ]);
  const erro = leitores.error ?? credenciais.error ?? usos.error;
  if (erro) return responderErroBanco(res, erro, 'Não foi possível consultar os leitores.');

  const porLeitor = new Map(credenciais.data.map((c) => [c.id_leitor, c]));
  const usoPorLeitor = new Map(usos.data.map((u) => [u.id_leitor, u]));
  const agora = Date.now();
  return res.json({
    limite_offline_segundos: LIMITE_SINAL_LEITOR_SEGUNDOS,
    leitores: leitores.data.map((leitor) => {
      const credencial = porLeitor.get(leitor.id_leitor);
      const { id_leitor: _ignorado, ...uso } = usoPorLeitor.get(leitor.id_leitor) ?? {};
      return {
        ...leitor,
        conexao: leitor.status === 'ATIVO' && leitorComSinalRecente(leitor.ultimo_sinal_em, agora) ? 'ONLINE' : 'OFFLINE',
        credencial_configurada: Boolean(credencial?.chave_sha256),
        permite_exclusao: credencial?.permite_exclusao === true,
        associacao: uso.id_uso ? uso : null,
      };
    }),
  });
};

/**
 * POST /api/rfid/leitor/:id/credencial (Administrador)
 * Gera uma nova chave para o dispositivo. A chave aparece uma única vez nesta resposta;
 * o banco guarda apenas o SHA-256. Gerar de novo invalida a chave anterior.
 */
export const emitirCredencial = async (req, res) => {
  if (!idRfidValido(req.params.id)) return res.status(400).json({ erro: 'ID do leitor inválido.' });
  const id = Number(req.params.id);
  const leitor = await supabase.from('leitor_rfid').select('id_leitor,codigo_equipamento,status').eq('id_leitor', id).maybeSingle();
  if (leitor.error) return responderErroBanco(res, leitor.error, 'Não foi possível gerar a credencial.');
  if (!leitor.data) return res.status(404).json({ erro: 'Leitor não encontrado.' });

  const chave = randomBytes(32).toString('hex');
  const { error } = await supabase.from('rfid_dispositivo_credencial').upsert(
    { id_leitor: id, chave_sha256: createHash('sha256').update(chave).digest('hex') },
    { onConflict: 'id_leitor' },
  );
  if (error) return responderErroBanco(res, error, 'Não foi possível gerar a credencial.');
  return res.status(201).json({
    id_leitor: id,
    codigo_equipamento: leitor.data.codigo_equipamento,
    chave,
    aviso: 'Copie a chave agora. Ela não será exibida novamente.',
  });
};

/** DELETE /api/rfid/leitor/:id/credencial (Administrador) — o dispositivo deixa de autenticar. */
export const revogarCredencial = async (req, res) => {
  if (!idRfidValido(req.params.id)) return res.status(400).json({ erro: 'ID do leitor inválido.' });
  const { data, error } = await supabase.from('rfid_dispositivo_credencial')
    .update({ chave_sha256: null }).eq('id_leitor', Number(req.params.id)).select('id_leitor').maybeSingle();
  if (error) return responderErroBanco(res, error, 'Não foi possível revogar a credencial.');
  if (!data) return res.status(404).json({ erro: 'Este leitor ainda não tem credencial.' });
  return res.sendStatus(204);
};

/** PATCH /api/rfid/leitor/:id/exclusao { permite_exclusao } (Administrador) */
export const definirPermissaoExclusao = async (req, res) => {
  if (!idRfidValido(req.params.id) || typeof req.body?.permite_exclusao !== 'boolean') {
    return res.status(400).json({ erro: 'Informe o leitor e se ele pode realizar exclusões.' });
  }
  const { data, error } = await supabase.from('rfid_dispositivo_credencial')
    .update({ permite_exclusao: req.body.permite_exclusao }).eq('id_leitor', Number(req.params.id))
    .select('id_leitor,permite_exclusao').maybeSingle();
  if (error) return responderErroBanco(res, error, 'Não foi possível alterar a autorização de exclusão.');
  if (!data) return res.status(404).json({ erro: 'Gere a credencial do leitor primeiro.' });
  return res.json(data);
};

/**
 * DELETE /api/rfid/leitor/:id (Administrador)
 * Leitor sem nenhum registro é apagado. Com histórico, é descartado: some da lista,
 * perde a chave e a associação, e o histórico continua apontando para ele.
 */
export const excluirLeitor = async (req, res) => {
  if (!idRfidValido(req.params.id)) return res.status(400).json({ erro: 'ID do leitor inválido.' });
  const { data, error } = await supabase.rpc('leitor_rfid_excluir', {
    p_id_leitor: Number(req.params.id), p_usuario: req.usuario.id_usuario, p_contexto: contextoRequisicao(req),
  });
  if (error) {
    const status = { P0002: 404, 42501: 403, 55000: 409 }[error.code];
    if (status) return res.status(status).json({ erro: error.message });
    return responderErroBanco(res, error, 'Não foi possível excluir o leitor.');
  }
  return res.json(data);
};
