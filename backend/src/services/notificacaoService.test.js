import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { montarNotificacoes } = await import('./notificacaoService.js');

// 07/12/2026 14:00 em Brasília.
const agora = new Date('2026-12-07T17:00:00Z');
const pao = { id_produto: 1, nome: 'Pão de Leite' };
const bolo = { id_produto: 2, nome: 'Bolo' };
const pacote = (id, idLote, validade, produto = pao) => ({
  id_pacote: id, lote: { id_lote: idLote, codigo_lote: `L${idLote}`, data_validade: validade, produto },
});
const vazio = { pacotes: [], produtos: [], leitores: [], usos: [], cadastros: [] };
const montar = (dados, perfil = 'Administrador', idUsuario = 1) =>
  montarNotificacoes({ ...vazio, ...dados }, { perfil, idUsuario, agora }).notificacoes;

describe('notificações do painel', () => {
  it('sem problemas no banco, não há notificação', () => {
    expect(montar({ pacotes: [pacote(1, 1, '2027-01-30')] })).toEqual([]);
  });

  it('avisa lote vencido e lote perto da validade, agrupando os pacotes', () => {
    const lista = montar({
      pacotes: [pacote(1, 10, '2026-12-05'), pacote(2, 10, '2026-12-05'), pacote(3, 11, '2026-12-08'), pacote(4, 12, '2026-12-07')],
    });
    expect(lista.map((n) => n.id)).toEqual(['vencido:10', 'vencendo:12', 'vencendo:11']);
    expect(lista[0].descricao).toBe('Pão de Leite (lote L10) venceu em 05/12/2026. 2 pacotes ainda no estoque.');
    expect(lista[0].data).toBe('2026-12-06T03:00:00.000Z');
    expect(lista[1].descricao).toContain('vence hoje');
    expect(lista[2].descricao).toContain('vence amanhã');
  });

  it('o resumo conta pacotes como os cards do dashboard (vencidos e até 7 dias)', () => {
    const pacotes = [
      pacote(1, 10, '2026-12-05'), pacote(2, 10, '2026-12-05'), pacote(3, 13, '2026-11-01'),
      pacote(4, 11, '2026-12-07'), pacote(5, 11, '2026-12-07'), pacote(6, 12, '2026-12-14'),
      pacote(7, 14, '2026-12-15'), pacote(8, 15, null),
    ];
    const { resumo, total } = montarNotificacoes({ ...vazio, pacotes }, { perfil: 'Administrador', idUsuario: 1, agora });
    expect(resumo).toEqual({ pacotes_vencidos: 3, pacotes_a_vencer: 3, lotes_vencidos: 2, lotes_a_vencer: 2 });
    expect(total).toBe(4);
  });

  it('o sino mostra no máximo 30; a página de Alertas recebe todas', () => {
    const pacotes = Array.from({ length: 35 }, (_, i) => pacote(i + 1, i + 1, '2026-12-01'));
    const contexto = { perfil: 'Administrador', idUsuario: 1, agora };
    expect(montarNotificacoes({ ...vazio, pacotes }, contexto).notificacoes).toHaveLength(30);
    const todas = montarNotificacoes({ ...vazio, pacotes }, { ...contexto, todas: true });
    expect(todas.notificacoes).toHaveLength(35);
    expect(todas.resumo.pacotes_vencidos).toBe(35);
  });

  it('estoque baixo só para produtos com mínimo definido e só para a gestão', () => {
    const dados = {
      pacotes: [pacote(1, 1, '2027-01-30')],
      produtos: [{ ...pao, estoque_minimo: 3 }, { ...bolo, estoque_minimo: 1 }],
    };
    const lista = montar(dados);
    expect(lista.map((n) => n.id)).toEqual(['estoque:1', 'estoque:2']);
    expect(lista[0].descricao).toBe('Pão de Leite tem 1 pacote no estoque. O mínimo é 3.');
    expect(lista[1].descricao).toBe('Bolo tem 0 pacotes no estoque. O mínimo é 1.');
    expect(montar(dados, 'Operador')).toEqual([]);
  });

  it('leitor em uso sem sinal: a gestão vê todos, o operador só o dele', () => {
    const dados = {
      leitores: [
        { id_leitor: 1, codigo_equipamento: 'ESP-01', localizacao: 'Doca', ultimo_sinal_em: '2026-12-07T16:40:00+00:00' },
        { id_leitor: 2, codigo_equipamento: 'ESP-02', localizacao: 'Câmara', ultimo_sinal_em: '2026-12-07T16:59:50+00:00' },
      ],
      usos: [
        { id_leitor: 1, id_usuario: 7, operador: 'Ana', iniciado_em: '2026-12-07T15:00:00+00:00' },
        { id_leitor: 2, id_usuario: 8, operador: 'Beto', iniciado_em: '2026-12-07T15:00:00+00:00' },
      ],
    };
    const gestao = montar(dados);
    expect(gestao.map((n) => n.id)).toEqual(['leitor:1:2026-12-07T16:40:00+00:00']);
    expect(gestao[0].descricao).toBe('ESP-01 (Doca) está em uso por Ana, mas parou de enviar sinal.');
    expect(montar(dados, 'Operador', 7)).toHaveLength(1);
    expect(montar(dados, 'Operador', 8)).toEqual([]);
  });

  it('leitor ligado agora há pouco ainda não gera aviso', () => {
    const lista = montar({
      leitores: [{ id_leitor: 1, codigo_equipamento: 'ESP-01', localizacao: 'Doca', ultimo_sinal_em: null }],
      usos: [{ id_leitor: 1, id_usuario: 7, operador: 'Ana', iniciado_em: '2026-12-07T16:58:00+00:00' }],
    });
    expect(lista).toEqual([]);
  });

  it('junta os cadastros pendentes em uma notificação ligada ao envio mais recente', () => {
    const lista = montar({
      cadastros: [
        { id: 'a', recebido_em: '2026-12-07T16:00:00+00:00', produto: { nome: 'Bolo' } },
        { id: 'b', recebido_em: '2026-12-07T16:30:00+00:00', produto: { nome: 'Pão de Leite' } },
      ],
    }, 'Operador');
    expect(lista).toHaveLength(1);
    expect(lista[0].id).toBe('cadastro:b');
    expect(lista[0].descricao).toBe('2 etiquetas lidas esperam confirmação no Cadastro RFID. A última foi de Pão de Leite.');
  });
});
