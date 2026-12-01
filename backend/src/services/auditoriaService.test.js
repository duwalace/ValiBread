import { describe, expect, it, vi } from 'vitest';

const { selecionar, listarLeitores } = vi.hoisted(() => ({ selecionar: vi.fn(), listarLeitores: vi.fn() }));
vi.mock('../config/supabase.js', () => ({
  default: { from: tabela => ({ select: (campos, opcoes) => selecionar(tabela, campos, opcoes) }) },
}));
vi.mock('../models/rfidModel.js', () => ({ listarLeitores }));

import { obterSupervisao } from './auditoriaService.js';

describe('supervisão administrativa', () => {
  it('agrega eventos de gerentes, falhas recorrentes e leitores ativos sem sinal', async () => {
    const antes = '2026-12-01T12:00:00Z';
    const depois = '2026-12-01T13:00:00Z';
    const consultas = [];
    selecionar.mockImplementation((tabela, campos, opcoes) => {
      let resultado;
      if (tabela === 'usuario' && campos.includes('!inner')) {
        resultado = { data: [{ id_usuario: 2, nome: 'Gerente em atividade' }, { id_usuario: 3, nome: 'Gerente sem eventos' }] };
      } else if (tabela === 'usuario') {
        resultado = { data: [{ id_usuario: 2, nome: 'Gerente em atividade' }, { id_usuario: 4, nome: 'Responsável antigo' }] };
      } else if (opcoes?.count === 'exact') {
        resultado = { data: [{ id_auditoria: 12, id_usuario: 2, acao: 'Retorno ao estoque' }], count: 15 };
      } else if (campos.includes('id_usuario')) {
        resultado = { data: [
          { id_auditoria: 14, id_usuario: 2, data_hora: depois },
          { id_auditoria: 13, id_usuario: 4, data_hora: antes },
          { id_auditoria: 12, id_usuario: 2, data_hora: antes },
        ] };
      } else {
        resultado = { data: [
          { id_auditoria: 16, modulo: 'RFID', acao: 'Captura de EPC', data_hora: depois },
          { id_auditoria: 15, modulo: 'RFID', acao: 'Captura de EPC', data_hora: antes },
        ] };
      }
      const consulta = {
        eq: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(),
        lt: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        then: resolver => Promise.resolve(resultado).then(resolver),
      };
      consultas.push(consulta);
      return consulta;
    });

    listarLeitores.mockResolvedValue([
      { id_leitor: 1, status: 'ATIVO', ultimo_sinal_em: '2026-12-01T13:59:15Z' },
      { id_leitor: 2, status: 'ATIVO', ultimo_sinal_em: '2026-12-01T13:59:14Z' },
      { id_leitor: 3, status: 'INATIVO', ultimo_sinal_em: null },
      { id_leitor: 4, status: 'ATIVO', ultimo_sinal_em: null },
    ]);
    const resumo = await obterSupervisao(7, new Date('2026-12-01T14:00:00Z'));

    expect(resumo.totais).toEqual({
      gerentes_ativos: 2, gerentes_ativos_com_eventos: 1, operacoes_criticas: 15,
      falhas_registradas: 2, leitores_ativos_sem_sinal: 2,
    });
    expect(resumo.gerentes).toEqual([
      { id_usuario: 2, nome: 'Gerente em atividade', gerente_ativo: true, eventos: 2, ultima_atividade: depois },
      { id_usuario: 4, nome: 'Responsável antigo', gerente_ativo: false, eventos: 1, ultima_atividade: antes },
      { id_usuario: 3, nome: 'Gerente sem eventos', gerente_ativo: true, eventos: 0, ultima_atividade: null },
    ]);
    expect(resumo.leitores.map(leitor => leitor.online)).toEqual([true, false, false, false]);
    expect(resumo.operacoes_criticas[0].nome_usuario).toBe('Gerente em atividade');
    expect(resumo.falhas_por_operacao).toEqual([{ modulo: 'RFID', acao: 'Captura de EPC', total: 2, ultima: depois }]);
    expect(consultas[0].gte).toHaveBeenCalledWith('data_hora', '2026-11-24T14:00:00.000Z');
    expect(consultas[0].eq).toHaveBeenCalledWith('perfil_usuario', 'Gerente');
    expect(consultas[1].gte).toHaveBeenCalledWith('status_http', 500);
  });
});
