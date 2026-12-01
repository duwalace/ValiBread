export const LIMITE_SINAL_LEITOR_SEGUNDOS = 45;

export const leitorComSinalRecente = (ultimoSinal, agora = Date.now()) => {
  const idadeMs = ultimoSinal ? agora - Date.parse(ultimoSinal) : Infinity;
  return Number.isFinite(idadeMs) && idadeMs >= 0 && idadeMs <= LIMITE_SINAL_LEITOR_SEGUNDOS * 1000;
};
