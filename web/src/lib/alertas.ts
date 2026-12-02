export const alertaDeValidade = (tipo?: string) =>
  tipo === "VALIDADE" || tipo === "VENCIMENTO_PROXIMO";

export const formatarTipoAlerta = (tipo?: string) => ({
  VENCIMENTO_PROXIMO: "Vencimento próximo",
  VALIDADE: "Validade",
  ESTOQUE_BAIXO: "Estoque baixo",
  ETIQUETA_INATIVA: "Etiqueta RFID inativa",
}[tipo || ""] || (tipo || "Alerta").replace(/_/g, " ").toLowerCase().replace(/^./, letra => letra.toUpperCase()));
