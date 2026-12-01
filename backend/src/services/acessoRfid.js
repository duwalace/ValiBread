export const PERFIS_RFID = ['Administrador', 'Gerente', 'Operador'];
export const salaRfidDoUsuario = (id) => `rfid:usuario:${id}`;

export async function notificarResponsavelRfid(id, evento, dados) {
  try {
    const { io } = await import('../server.js');
    io.to(salaRfidDoUsuario(id)).emit(evento, dados);
  } catch {
    console.warn('[RFID] Eventual atualização em tempo real indisponível.');
  }
}

export const idRfidValido = (id) =>
  (typeof id === 'number' || typeof id === 'string') &&
  /^[1-9][0-9]{0,9}$/.test(String(id)) && Number(id) <= 2147483647;
