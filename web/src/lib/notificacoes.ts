import api from "./api";
import { lerInstanteUtc } from "./datas";

export type TipoNotificacao = "vencido" | "vencendo" | "estoque" | "leitor" | "cadastro";

export interface Notificacao {
  id: string;
  tipo: TipoNotificacao;
  titulo: string;
  descricao: string;
  /** Instante do acontecimento (ISO) ou null quando não há um momento certo. */
  data: string | null;
  /** Página do painel onde o problema é resolvido. */
  link: string;
  /** Só em "vencido" e "vencendo": dias até a validade (negativo = vencido), pacotes do lote e a validade. */
  dias?: number;
  pacotes?: number;
  data_validade?: string;
}

/** Mesma conta dos cards "A vencer" e "Vencidos" do dashboard. */
export interface ResumoValidade {
  pacotes_vencidos: number;
  pacotes_a_vencer: number;
  lotes_vencidos: number;
  lotes_a_vencer: number;
}

export interface RespostaNotificacoes {
  total: number;
  resumo: ResumoValidade;
  notificacoes: Notificacao[];
}

/** Sino: as 30 primeiras. Página de Alertas: todas (`todas = true`). */
export const fetchNotificacoes = async (todas = false): Promise<RespostaNotificacoes> => {
  const { data } = await api.get<RespostaNotificacoes>("/api/notificacoes", { params: todas ? { todas: 1 } : undefined });
  return data;
};

/** Chave do React Query: o sino, o card do dashboard e o contador do dashboard global compartilham a mesma busca. */
export const chaveNotificacoes = (idUsuario: string, todas = false) => ["notificacoes", idUsuario, todas ? "todas" : "sino"];

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

// As notificações são calculadas na hora pelo backend. Quais já foram lidas fica
// guardado neste navegador, separado por usuário.
type Armazenamento = Pick<Storage, "getItem" | "setItem">;
const chaveLidas = (idUsuario: string) => `valibread:notificacoes-lidas:${idUsuario}`;

export const lerIdsLidos = (idUsuario: string, armazenamento: Armazenamento = localStorage): Set<string> => {
  try {
    const valor: unknown = JSON.parse(armazenamento.getItem(chaveLidas(idUsuario)) ?? "[]");
    return new Set(Array.isArray(valor) ? valor.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
};

/** Salva só os ids que ainda existem, para a lista não crescer sem parar. */
export const salvarIdsLidos = (
  idUsuario: string, lidos: Set<string>, idsAtuais: string[], armazenamento: Armazenamento = localStorage,
) => {
  try {
    armazenamento.setItem(chaveLidas(idUsuario), JSON.stringify(idsAtuais.filter((id) => lidos.has(id))));
  } catch {
    // Navegador sem armazenamento (ex.: modo privado restrito): a leitura vale só nesta sessão.
  }
};

/** "agora", "há 5 min", "há 3 h", "há 2 d". */
export const tempoRelativo = (valor: string, agora = Date.now()): string => {
  const instante = lerInstanteUtc(valor).getTime();
  if (Number.isNaN(instante)) return "";
  const minutos = Math.floor((agora - instante) / 60_000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  return `há ${Math.floor(horas / 24)} d`;
};
