import supabase from '../config/supabase.js';
import { obterStatusErroRfid } from './dispositivoService.js';

export const inteiroPositivo = (valor) =>
  Number.isInteger(valor) && valor > 0 && valor <= 2147483647;

export const validadeIso = (valor) => {
  if (typeof valor !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(valor) ||
      valor.startsWith('0000-')) return false;
  const data = new Date(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
};

export const salvarOperacaoRfid = async (req, res, acao, campos, status = 201) => {
  const cadastro = acao === 'CADASTRO';
  const { data, error } = await supabase.rpc(cadastro ? 'rfid_cadastrar_com_validade' : 'rfid_salvar_produto', {
    ...(cadastro ? {} : { p_acao: acao }),
    p_usuario: req.usuario.id_usuario,
    ...campos,
  });
  if (error) {
    const codigo = error.code === '42501' ? 403 : obterStatusErroRfid(error);
    if (codigo === 500) console.error('[rfid_salvar_produto]', error.message);
    return res.status(codigo).json({
      erro: codigo === 500 ? 'Não foi possível gravar a operação RFID.' :
        codigo === 409 ? 'A etiqueta ou o pacote já tem uma associação.' : error.message,
    });
  }
  return res.status(status).json(acao === 'ASSOCIACAO' ? data.etiqueta : data);
};
