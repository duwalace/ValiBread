import { describe, expect, it } from 'vitest';
import { escolherEtiquetaAtual, etiquetaEmUso } from './etiquetaAtual.js';

const linha = (id_rfid, status, situacao) => ({ id_rfid, status, pacote: { id_pacote: id_rfid * 10, status: situacao } });

describe('etiqueta reutilizada', () => {
  it('escolhe a linha do produto que está no estoque', () => {
    expect(escolherEtiquetaAtual([linha(1, 'INATIVO', 'EXCLUIDO'), linha(2, 'ATIVO', 'EM_ESTOQUE')]).id_rfid).toBe(2);
    expect(escolherEtiquetaAtual([linha(3, 'ATIVO', 'SEPARADO'), linha(4, 'INATIVO', 'EXCLUIDO')]).id_rfid).toBe(3);
  });

  it('sem produto no estoque, mostra o uso mais recente', () => {
    expect(escolherEtiquetaAtual([linha(1, 'INATIVO', 'EXCLUIDO'), linha(2, 'INATIVO', 'EXPEDIDO')]).id_rfid).toBe(2);
    expect(escolherEtiquetaAtual([])).toBeNull();
    expect(escolherEtiquetaAtual(null)).toBeNull();
  });

  it('só fica presa com pacote em estoque ou separado', () => {
    expect(etiquetaEmUso([linha(1, 'INATIVO', 'EXCLUIDO'), linha(2, 'ATIVO', 'EXPEDIDO')])).toBe(false);
    expect(etiquetaEmUso([linha(1, 'INATIVO', 'EM_ESTOQUE')])).toBe(true);
    expect(etiquetaEmUso([])).toBe(false);
  });
});
