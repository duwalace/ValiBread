/**
 * Datas exibidas sempre no horário de Brasília, igual em qualquer computador,
 * mesmo que o Windows esteja em outro fuso (por exemplo, ajustado por VPN).
 */
export const FUSO_BRASIL = "America/Sao_Paulo";

/**
 * O banco devolve as datas com fuso (ex.: "2026-12-02T22:10:00+00:00").
 * Um valor antigo sem fuso está em UTC: sem o "Z", o navegador o leria
 * como horário local (3 h a mais).
 */
export const lerInstanteUtc = (valor: string): Date =>
  new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(valor) ? valor : `${valor}Z`);

/** "02/12/2026, 19:10:00" a partir de um instante vindo da API. */
export const formatarDataHora = (valor?: string | null): string => {
  if (!valor) return "—";
  const data = lerInstanteUtc(valor);
  return Number.isNaN(data.getTime()) ? "—" : data.toLocaleString("pt-BR", { timeZone: FUSO_BRASIL });
};

/** "02/12/26, 19:10" (curto) a partir de um instante vindo da API. */
export const formatarDataHoraCurta = (valor?: string | null): string => {
  if (!valor) return "—";
  const data = lerInstanteUtc(valor);
  return Number.isNaN(data.getTime())
    ? "—"
    : data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: FUSO_BRASIL });
};

/** "02/12/2026": o dia em Brasília de um instante vindo da API. */
export const formatarDiaDoInstante = (valor?: string | null): string => {
  if (!valor) return "—";
  const data = lerInstanteUtc(valor);
  return Number.isNaN(data.getTime()) ? "—" : data.toLocaleDateString("pt-BR", { timeZone: FUSO_BRASIL });
};

/** "02/12/2026" a partir de uma data sem horário ("2026-12-02"). */
export const formatarDia = (valor?: string | null): string => {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return "—";
  const [ano, mes, dia] = valor.split("-");
  return `${dia}/${mes}/${ano}`;
};
