import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
import { acompanharLeitor } from './acessoRfid.js';

const criarSocket = (perfil, salas = []) => {
  const rooms = new Set(['id-do-socket', 'rfid:painel', 'rfid:usuario:5', ...salas]);
  return {
    data: { perfil }, rooms,
    join: vi.fn((sala) => rooms.add(sala)),
    leave: vi.fn((sala) => rooms.delete(sala)),
  };
};

describe('acompanhar um leitor na Leitura Avulsa', () => {
  it('o Operador não acompanha leitores de outras pessoas', () => {
    const socket = criarSocket('Operador');
    expect(acompanharLeitor(socket, 2)).toEqual({ ok: false, erro: 'Sem permissão.' });
    expect(socket.join).not.toHaveBeenCalled();
  });

  it('a gestão troca de leitor sem acumular salas e mantém a própria sala', () => {
    const socket = criarSocket('Gerente', ['rfid:leitor:1']);
    expect(acompanharLeitor(socket, 2)).toEqual({ ok: true });
    expect([...socket.rooms]).toEqual(['id-do-socket', 'rfid:painel', 'rfid:usuario:5', 'rfid:leitor:2']);
    expect(acompanharLeitor(socket, null)).toEqual({ ok: true });
    expect([...socket.rooms]).toEqual(['id-do-socket', 'rfid:painel', 'rfid:usuario:5']);
  });

  it('recusa identificador inválido', () => {
    expect(acompanharLeitor(criarSocket('Administrador'), 'abc')).toEqual({ ok: false, erro: 'Leitor inválido.' });
  });
});
