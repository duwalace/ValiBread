/**
 * Uma etiqueta física pode ter várias linhas em rfid_etiqueta: uma por pacote que já a usou
 * (a reutilização preserva o vínculo antigo para o histórico). Estas regras escolhem a linha
 * que representa a etiqueta agora.
 */
export const SITUACOES_NO_ESTOQUE = ['EM_ESTOQUE', 'SEPARADO'];

const noEstoque = (linha) => SITUACOES_NO_ESTOQUE.includes(linha?.pacote?.status);

/** Prioridade: ativa com pacote no estoque → pacote no estoque → ativa → a mais recente. */
export const escolherEtiquetaAtual = (linhas) => {
  if (!linhas) return null;
  if (!Array.isArray(linhas)) return linhas;
  const recentes = [...linhas].sort((a, b) => (b.id_rfid ?? 0) - (a.id_rfid ?? 0));
  return recentes.find((linha) => linha.status === 'ATIVO' && noEstoque(linha))
    ?? recentes.find(noEstoque)
    ?? recentes.find((linha) => linha.status === 'ATIVO')
    ?? recentes[0]
    ?? null;
};

/** A etiqueta só fica presa enquanto algum pacote dela estiver no estoque. */
export const etiquetaEmUso = (linhas) => (Array.isArray(linhas) ? linhas : [linhas]).some(noEstoque);
