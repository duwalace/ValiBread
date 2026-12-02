import supabase from '../config/supabase.js';
import { inteiroPositivo, validadeIso } from '../services/cadastroRfidService.js';
import { obterCodigoErroRfid, obterStatusErroRfid } from '../services/dispositivoService.js';
import { notificarLeituraRfid, notificarPainelRfid } from '../services/acessoRfid.js';

const uuidValido = (id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
const locaisPorPagina = 20;

function responderErro(res, erro) {
  const status = erro.code === '42501' ? 403 : obterStatusErroRfid(erro);
  if (status === 500) console.error('[Cadastro leitor RFID]', erro.message);
  const codigo = obterCodigoErroRfid(erro);
  if (status !== 500) res.locals.auditoria = { ...res.locals.auditoria, resultado: 'RECUSADA', motivo: codigo ?? 'RECUSADA' };
  return res.status(status).json({
    erro: status === 500 ? 'Não foi possível processar o cadastro do leitor.' : erro.message,
    ...(codigo ? { codigo } : {}),
  });
}

export const receberCadastroLeitor = async (req, res) => {
  const { codigo_fita, produto_id, quantidade, id_local } = req.body ?? {};
  const epc = typeof codigo_fita === 'string' ? codigo_fita.trim().toUpperCase() : '';
  if (!/^(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$/.test(epc) ||
      ![produto_id, quantidade, id_local].every(inteiroPositivo) || quantidade > 999) {
    return res.status(400).json({ erro: 'Informe UID, produto, quantidade de 1 a 999 e o ID de um lote cadastrado no site.' });
  }
  const { id: leitor } = req.leitorRfid;
  res.locals.auditoria = { operacao: 'cadastro', epc };
  const { data, error } = await supabase.rpc('rfid_receber_cadastro_local', {
    p_epc: epc, p_produto: produto_id, p_quantidade: quantidade, p_local: id_local, p_leitor: leitor,
  });
  if (error?.code === '23503') return res.status(404).json({ erro: 'Produto do leitor não encontrado.' });
  if (error) return responderErro(res, error);
  res.locals.auditoria = { ...res.locals.auditoria, resultado: 'CONCLUIDA' };
  await notificarPainelRfid('rfid:fila-atualizada', { id_leitor: leitor });
  await notificarLeituraRfid(leitor, {
    epc, id_leitura: 0, data_hora: new Date().toISOString(), rssi: null, ja_cadastrado: false, pacote: null, origem: 'cadastro',
  });
  return res.status(202).json({ id: data, mensagem: 'Recebido. Revise e confirme no painel RFID.' });
};

export const listarLocaisLeitor = async (req, res) => {
  const pagina = req.query.pagina ?? '0';
  const inicio = Number(pagina) * locaisPorPagina;
  if (typeof pagina !== 'string' || !/^(0|[1-9]\d{0,8})$/.test(pagina) || inicio + locaisPorPagina > 2147483647) {
    return res.status(400).json({ erro: 'Página inválida.' });
  }
  const { data, error } = await supabase.from('local_armazenamento')
    .select('id_local,codigo').eq('ativo', true).order('id_local').range(inicio, inicio + locaisPorPagina);
  if (error) return responderErro(res, error);
  return res.json({ locais: data.slice(0, locaisPorPagina), tem_mais: data.length > locaisPorPagina });
};

export const listarCadastrosLeitor = async (req, res) => {
  const { data, error } = await supabase.from('cadastro_rfid_pendente')
    .select('id,epc,id_produto,id_leitor,id_local,quantidade,setor,lote,recebido_em,produto(nome,prazo_validade_dias),local_armazenamento(id_local,codigo,localizacao,ativo)')
    .not('id_leitor', 'is', null)
    .order('recebido_em').order('id').limit(50);
  if (error) return responderErro(res, error);
  return res.json(data);
};

export const confirmarCadastroLeitor = async (req, res) => {
  const { id } = req.params;
  const { id_local, data_validade, data_fabricacao } = req.body ?? {};
  if (!uuidValido(id) || !inteiroPositivo(id_local) ||
      !validadeIso(data_fabricacao ?? data_validade) || (data_validade != null && !validadeIso(data_validade))) {
    return res.status(400).json({ erro: 'Informe um cadastro, um local ativo e a data de fabricação ou validade.' });
  }
  const { data, error } = await supabase.rpc('rfid_confirmar_cadastro_privado', {
    p_envio: id, p_usuario: req.usuario.id_usuario, p_local: id_local,
    p_fabricacao: data_fabricacao ?? null, p_validade: data_validade ?? null,
  });
  if (error) return responderErro(res, error);
  return res.status(201).json(data);
};

export const descartarCadastroLeitor = async (req, res) => {
  const { id } = req.params;
  if (!uuidValido(id)) return res.status(400).json({ erro: 'Identificador de envio inválido.' });
  const { data, error } = await supabase.from('cadastro_rfid_pendente').delete()
    .eq('id', id).not('id_leitor', 'is', null).select('id').maybeSingle();
  if (error) return responderErro(res, error);
  if (!data) return res.status(404).json({ erro: 'Envio já finalizado ou descartado.' });
  return res.sendStatus(204);
};
