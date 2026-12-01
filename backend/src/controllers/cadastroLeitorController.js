import supabase from '../config/supabase.js';
import { inteiroPositivo, validadeIso } from '../services/cadastroRfidService.js';
import { obterStatusErroRfid } from '../services/dispositivoService.js';
import { notificarResponsavelRfid } from '../services/acessoRfid.js';

const uuidValido = (id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);

function responderErro(res, erro) {
  const status = erro.code === '42501' ? 403 : obterStatusErroRfid(erro);
  if (status === 500) console.error('[Cadastro leitor RFID]', erro.message);
  return res.status(status).json({ erro: status === 500 ? 'Não foi possível processar o cadastro do leitor.' : erro.message });
}

export const receberCadastroLeitor = async (req, res) => {
  const { codigo_fita, produto_id, quantidade, setor, lote } = req.body ?? {};
  const epc = typeof codigo_fita === 'string' ? codigo_fita.trim().toUpperCase() : '';
  const setorInformado = typeof setor === 'string' ? setor.trim() : '';
  if (!/^(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$/.test(epc) ||
      !inteiroPositivo(produto_id) || !inteiroPositivo(quantidade) || quantidade > 999 ||
      !setorInformado || setorInformado.length > 80 || typeof lote !== 'string' || !/^\d{2}$/.test(lote)) {
    return res.status(400).json({ erro: 'Informe UID, ID do produto, quantidade de 1 a 999, setor e lote de dois dígitos.' });
  }
  const { id: leitor, responsavel } = req.leitorRfid;
  const { data, error } = await supabase.rpc('rfid_receber_cadastro_privado', {
    p_epc: epc, p_produto: produto_id, p_quantidade: quantidade, p_setor: setorInformado, p_lote: lote,
    p_leitor: leitor, p_responsavel: responsavel,
  });
  if (error?.code === '23503') return res.status(404).json({ erro: 'Produto do leitor não encontrado.' });
  if (error) return responderErro(res, error);
  await notificarResponsavelRfid(responsavel, 'rfid:fila-atualizada');
  return res.status(202).json({ id: data, mensagem: 'Recebido. Revise e confirme no painel RFID.' });
};

export const listarCadastrosLeitor = async (req, res) => {
  const { data, error } = await supabase.from('cadastro_rfid_pendente')
    .select('id,epc,id_produto,quantidade,setor,lote,recebido_em,produto(nome,prazo_validade_dias)')
    .eq('id_responsavel', req.usuario.id_usuario)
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
    .eq('id', id).eq('id_responsavel', req.usuario.id_usuario).select('id').maybeSingle();
  if (error) return responderErro(res, error);
  if (!data) return res.status(404).json({ erro: 'Envio já finalizado ou descartado.' });
  return res.sendStatus(204);
};
