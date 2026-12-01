import { describe, expect, it, vi } from 'vitest';
import supabase from '../config/supabase.js';
import { buscarRelatorioCompleto } from './dashboardModel.js';

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));

describe('consulta de relatórios', () => {
  it('sinaliza falha da consulta em vez de retornar dados incompletos', async () => {
    const consulta = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      range: vi.fn(async () => ({ error: { message: 'conexão indisponível' } })),
    };
    supabase.from.mockReturnValue(consulta);

    await expect(buscarRelatorioCompleto({ tipo: 'Entrada' }))
      .rejects.toThrow('Erro ao consultar movimentações: conexão indisponível');
  });
});
