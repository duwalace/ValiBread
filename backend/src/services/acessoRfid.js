export const PERFIS_RFID = ['Administrador', 'Gerente', 'Operador'];
export const salaPainelRfid = 'rfid:painel';

export async function notificarPainelRfid(evento, dados) {
  try {
    const { io } = await import('../server.js');
    io.to(salaPainelRfid).emit(evento, dados);
  } catch {
    console.warn('[RFID] Eventual atualização em tempo real indisponível.');
  }
}

export const idRfidValido = (id) =>
  (typeof id === 'number' || typeof id === 'string') &&
  /^[1-9][0-9]{0,9}$/.test(String(id)) && Number(id) <= 2147483647;
