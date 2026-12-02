import supabase from '../config/supabase.js';

export const PERFIS_RFID = ['Administrador', 'Gerente', 'Operador'];
export const PERFIS_GESTAO_RFID = ['Administrador', 'Gerente'];
// Sala compartilhada: fila de cadastros do leitor (todos os perfis do Cadastro RFID).
export const salaPainelRfid = 'rfid:painel';
// Leituras de etiqueta vão só para quem está com o leitor e para a gestão que acompanha aquele leitor.
export const salaUsuarioRfid = (idUsuario) => `rfid:usuario:${idUsuario}`;
export const salaLeitorRfid = (idLeitor) => `rfid:leitor:${idLeitor}`;

const obterIo = async () => (await import('../server.js')).io;

export async function notificarPainelRfid(evento, dados) {
  try {
    (await obterIo()).to(salaPainelRfid).emit(evento, dados);
  } catch {
    console.warn('[RFID] Eventual atualização em tempo real indisponível.');
  }
}

/**
 * Entrega a etiqueta lida ao funcionário associado ao leitor (sala dele) e à gestão
 * que escolheu acompanhar esse leitor. Nunca falha a operação do leitor.
 */
export async function notificarLeituraRfid(idLeitor, dados) {
  try {
    const salas = [salaLeitorRfid(idLeitor)];
    const { data: uso } = await supabase.from('rfid_uso_leitor')
      .select('id_usuario').eq('id_leitor', idLeitor).is('encerrado_em', null).maybeSingle();
    if (uso?.id_usuario) salas.push(salaUsuarioRfid(uso.id_usuario));
    (await obterIo()).to(salas).emit('rfid:scan', { ...dados, id_leitor: idLeitor });
  } catch {
    console.warn('[RFID] Não foi possível avisar a Leitura Avulsa.');
  }
}

/**
 * Gestão escolhe qual leitor acompanhar (null = só o leitor associado à própria conta).
 * O Operador recebe apenas as leituras do leitor associado a ele.
 */
export const acompanharLeitor = (socket, idLeitor) => {
  if (!PERFIS_GESTAO_RFID.includes(socket.data.perfil)) return { ok: false, erro: 'Sem permissão.' };
  if (idLeitor !== null && !idRfidValido(idLeitor)) return { ok: false, erro: 'Leitor inválido.' };
  for (const sala of socket.rooms) if (sala.startsWith('rfid:leitor:')) socket.leave(sala);
  if (idLeitor !== null) socket.join(salaLeitorRfid(Number(idLeitor)));
  return { ok: true };
};

export const idRfidValido = (id) =>
  (typeof id === 'number' || typeof id === 'string') &&
  /^[1-9][0-9]{0,9}$/.test(String(id)) && Number(id) <= 2147483647;
