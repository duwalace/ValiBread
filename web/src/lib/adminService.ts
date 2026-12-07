import api from './api';

// --- Typings ---
export interface EtiquetaRfid {
  id_rfid: number;
  epc: string;
  status: "ATIVO" | "INATIVO" | "EXTRAVIADO";
  data_associacao?: string;
  id_pacote?: number;
  pacote?: {
    id_pacote: number;
    status?: PacoteStatus;
    lote?: { codigo_lote?: string; produto?: { nome?: string } };
  } | null;
}

export interface StatusLeitorRfid {
  id_leitor: number;
  codigo_equipamento: string;
  localizacao: string;
  status_cadastro: string;
  online: boolean;
  ultimo_sinal_em: string | null;
  limite_offline_segundos: number;
}

export interface RfidScan {
  epc: string;
  id_leitura: number;
  data_hora: string;
  id_leitor: number | null;
  rssi: number | null;
  ja_cadastrado: boolean;
  pacote?: {
    id_pacote: number;
    status: string;
    lote?: { codigo_lote: string; produto?: { nome: string } };
  } | null;
  /** Onde a etiqueta foi lida: menu do leitor, um dos modos ou consulta manual. */
  origem?: 'menu' | 'leitura' | 'saida' | 'exclusao' | 'cadastro';
}

/** Situação completa da etiqueta para a Leitura Avulsa. */
export interface SituacaoEtiqueta {
  epc: string;
  /** Já houve produto com esta etiqueta (pode estar no estoque, expedido ou excluído). */
  ja_cadastrado: boolean;
  /** Etiqueta livre: nova, ou o pacote anterior saiu do estoque (expedido ou excluído). */
  pode_cadastrar?: boolean;
  etiqueta: { id_rfid: number; status: 'ATIVO' | 'INATIVO' | 'EXTRAVIADO' } | null;
  pacote: {
    id_pacote: number;
    status: PacoteStatus;
    quantidade?: number | null;
    setor?: string | null;
    excluido_em?: string | null;
    local_armazenamento?: { codigo: string; localizacao: string } | null;
    lote?: { codigo_lote?: string; data_validade?: string | null; produto?: { nome?: string } | null } | null;
  } | null;
  envio_pendente: {
    id: string; id_leitor: number | null; quantidade: number; recebido_em: string; produto: string | null;
  } | null;
}

export const consultarEpcAvulso = async (epc: string): Promise<SituacaoEtiqueta> => {
  const { data } = await api.get<SituacaoEtiqueta>('/api/rfid/scan/consulta', { params: { epc } });
  return data;
};

/** Saída pela Leitura Avulsa (Administrador, Gerente e Operador). */
export const registrarSaidaPeloSite = async (
  dados: { epc: string; id_pacote: number; id_leitura?: number },
): Promise<void> => {
  await api.post('/api/rfid/saida', dados);
};

export interface DashboardData {
  visaoGeral: {
    totalItens: number;
    marcadosEntrega: number;
  };
  alertaValidade: {
    totalCriticos: number;
    grupos: { nome: string; quantidade: number; cor: string }[];
  };
  itensVencidos?: {
    totalVencidos: number;
    grupos: { nome: string; quantidade: number; cor: string }[];
  };
  movimentacaoMes: { nome: string; entradas: number; saidas: number }[];
  inventarioAtivoFEFO: {
    tagRfid: string;
    nome: string;
    lote: string;
    dataValidade: string;
    diasRestantes: number | null;
    critico: boolean;
  }[];
  alertasRecentes: {
    id_alerta: number;
    tipo_alerta: string;
    mensagem: string;
    data_hora: string;
    lote?: { id_lote?: number; codigo_lote?: string; data_validade?: string; produto?: { nome?: string } | null } | null;
  }[];
  totalAlertasRegistrados: number;
  geradoEm: string;
  produtosComEstoqueBaixo?: {
    id_produto: number;
    nome: string;
    estoque_minimo: number;
  }[];
}

export interface Produto {
  id_produto: number;
  nome: string;
  estoque_minimo: number;
  prazo_validade_dias?: number | null;
}

export interface Lote {
  id_lote: number;
  codigo_lote: string;
  data_fabricacao?: string;
  data_validade?: string;
  status: string;
  id_produto: number;
  produto?: {
    nome: string;
    estoque_minimo: number;
  };
}

// EXCLUIDO: exclusão lógica. O pacote fica preservado para o histórico e não conta no estoque.
export type PacoteStatus = 'EM_ESTOQUE' | 'SEPARADO' | 'EXPEDIDO' | 'EXCLUIDO';

export interface Pacote {
  id_pacote: number;
  status: PacoteStatus;
  quantidade?: number;
  setor?: string | null;
  excluido_em?: string | null;
  local_armazenamento?: LocalArmazenamento | null;
  lote?: {
    id_lote: number;
    codigo_lote: string;
    data_validade?: string;
    status?: string;
    produto?: { nome: string };
  };
  rfid_etiqueta?: {
    id_rfid: number;
    epc: string;
    status: string;
    data_associacao: string;
  } | null;
}

export interface Usuario {
  id_usuario: number;
  nome: string;
  email: string;
  id_perfil: number;
  ativo: boolean;
  perfil?: { nome: string } | null;
}

export type TipoMovimentacao = 'Entrada' | 'Saída' | 'Transferência';
/** Exclusão e restauração de pacote aparecem no histórico, mas não são movimentações de estoque. */
export type TipoEventoHistorico = TipoMovimentacao | 'Exclusão' | 'Restauração';

export interface Movimentacao {
  /** Número para movimentações; "evento-N" para exclusões e restaurações. */
  id_movimentacao: number | string;
  tipo_movimentacao: TipoEventoHistorico;
  data_hora: string;
  id_pacote: number;
  id_usuario: number | null;
  pacote?: {
    id_pacote: number;
    status: PacoteStatus | null;
    data_fabricacao?: string | null;
    lote?: {
      codigo_lote: string;
      data_fabricacao?: string | null;
      produto?: { nome: string };
    };
  };
  usuario?: { nome: string; email: string } | null;
  leitor_rfid?: { codigo_equipamento: string; localizacao: string } | null;
}

// --- Dashboard Services ---
export const fetchDashboardData = async (): Promise<DashboardData> => {
  const response = await api.get('/api/dashboard');
  return response.data;
};

// --- Lote Services ---
export const fetchLotes = async (): Promise<Lote[]> => {
  const response = await api.get('/api/lote');
  return response.data;
};

export const createLote = async (dados: Partial<Lote>): Promise<Lote> => {
  const response = await api.post('/api/lote', dados);
  return response.data;
};

export const updateLote = async ({ id, dados }: { id: number; dados: Partial<Lote> }): Promise<Lote> => {
  const response = await api.put(`/api/lote/${id}`, dados);
  return response.data;
};

export const deleteLote = async (id: number): Promise<void> => {
  await api.delete(`/api/lote/${id}`);
};

// --- Pacote Services (Status real de estoque: EM_ESTOQUE | SEPARADO | EXPEDIDO) ---
export const fetchPacotes = async (): Promise<Pacote[]> => {
  const response = await api.get('/api/pacote');
  return response.data;
};

export const createPacote = async (dados: { id_lote: number }): Promise<Pacote> => {
  const response = await api.post('/api/pacote', dados);
  return response.data;
};

/** Cadastro manual do Estoque: cria lote e pacote e grava a Entrada e o histórico juntos. */
export const cadastrarLoteManual = async (dados: {
  id_produto: number;
  codigo_lote: string;
  quantidade: number;
  id_local: number;
  data_fabricacao?: string;
  data_validade?: string;
}): Promise<{ lote: Lote; pacote: Pacote }> => {
  const response = await api.post('/api/pacote/manual', dados);
  return response.data;
};

export const updatePacoteStatus = async ({ id, status, justificativa }: { id: number; status: PacoteStatus; justificativa?: string }): Promise<Pacote> => {
  const response = await api.patch(`/api/pacote/${id}/status`, { status, justificativa });
  return response.data;
};

export const deletePacote = async (id: number): Promise<void> => {
  await api.delete(`/api/pacote/${id}`);
};

/** Exclusão lógica (Administrador e Gerente). O motivo vai para a auditoria. */
export const excluirPacoteLogico = async ({ id, motivo }: { id: number; motivo: string }): Promise<void> => {
  await api.patch(`/api/pacote/${id}/excluir`, { motivo });
};

/** Restauração de pacote excluído (somente Administrador). */
export const restaurarPacote = async (
  { id, motivo }: { id: number; motivo: string },
): Promise<{ etiqueta_reativada?: boolean; etiqueta_reutilizada?: boolean }> => {
  const { data } = await api.patch(`/api/pacote/${id}/restaurar`, { motivo });
  return data ?? {};
};

/** Mensagem da restauração: a etiqueta pode ter sido usada em outro produto nesse meio tempo. */
export const mensagemRestauracao = (resultado?: { etiqueta_reutilizada?: boolean }) =>
  resultado?.etiqueta_reutilizada
    ? "Pacote restaurado. A etiqueta continua no produto novo; este pacote ficou sem etiqueta ativa."
    : "Pacote restaurado ao estoque.";

// --- Produto Services (Para selects) ---
export const fetchProdutos = async (): Promise<Produto[]> => {
  const response = await api.get('/api/produto');
  return response.data;
};

// --- Usuario Services ---
export const fetchUsuarios = async (): Promise<Usuario[]> => {
  const response = await api.get('/api/usuario');
  return response.data;
};

export const createUsuario = async (dados: any): Promise<Usuario> => {
  const response = await api.post('/api/usuario', dados);
  return response.data;
};

export const updateUsuario = async ({ id, dados }: { id: number; dados: any }): Promise<Usuario> => {
  const response = await api.put(`/api/usuario/${id}`, dados);
  return response.data;
};

export const deleteUsuario = async (id: number): Promise<void> => {
  await api.delete(`/api/usuario/${id}`);
};

export const setUsuarioAtivo = async ({ id, ativo }: { id: number; ativo: boolean }): Promise<void> => {
  await api.patch(`/api/usuario/${id}/status`, { ativo });
};

export const resetUsuarioPassword = async ({ id, senha }: { id: number; senha: string }): Promise<void> => {
  await api.put(`/api/usuario/${id}/redefinir-senha`, { senha });
};

export const changePassword = async ({ id, senhaAtual, novaSenha }: { id: number; senhaAtual: string; novaSenha: string }): Promise<void> => {
  await api.put(`/api/usuario/${id}/senha`, { senhaAtual, novaSenha });
};

// --- Movimentação Services ---
export interface MovimentacaoFiltros {
  tipo?: TipoEventoHistorico;
  data_inicio?: string;
  data_fim?: string;
  id_produto?: number;
  id_pacote?: number;
}

export const fetchMovimentacoes = async (filtros: MovimentacaoFiltros = {}): Promise<Movimentacao[]> => {
  const params = new URLSearchParams();
  if (filtros.tipo) params.append('tipo', filtros.tipo);
  if (filtros.data_inicio) params.append('data_inicio', filtros.data_inicio);
  if (filtros.data_fim) params.append('data_fim', filtros.data_fim);
  if (filtros.id_produto) params.append('id_produto', String(filtros.id_produto));
  if (filtros.id_pacote) params.append('id_pacote', String(filtros.id_pacote));
  const response = await api.get(`/api/movimentacao?${params.toString()}`);
  return response.data;
};

export const fetchMovimentacoesPorPacote = async (id_pacote: number): Promise<Movimentacao[]> => {
  const response = await api.get(`/api/movimentacao/${id_pacote}`);
  return response.data;
};

export const registrarMovimentacao = async (dados: {
  id_pacote: number;
  tipo_movimentacao: TipoMovimentacao;
  observacao?: string;
}): Promise<Movimentacao> => {
  const response = await api.post('/api/movimentacao', dados);
  return response.data;
};

// --- RFID Services ---

export const fetchLeitoresDisponiveisRfid = async (): Promise<StatusLeitorRfid[]> => {
  const { data } = await api.get<StatusLeitorRfid[]>('/api/rfid/leitores-disponiveis');
  return data;
};

export interface UsoAtivoLeitorRfid {
  id_uso: number;
  id_leitor: number;
  em_meu_nome: boolean;
  operador: string | null;
  setor: string | null;
  iniciado_em: string;
}

export const fetchUsosAtivosLeitorRfid = async (): Promise<UsoAtivoLeitorRfid[]> => {
  const { data } = await api.get<UsoAtivoLeitorRfid[]>('/api/rfid/usos-ativos');
  return data;
};

/** Associa o leitor a um funcionário e setor (Administrador ou Gerente). */
export const associarLeitorRfid = async (
  { idLeitor, idUsuario, setor }: { idLeitor: number; idUsuario: number; setor: string },
): Promise<{ id_uso: number }> => {
  const { data } = await api.post(`/api/rfid/leitor/${idLeitor}/uso`, { id_usuario: idUsuario, setor });
  return data;
};

export const encerrarUsoLeitorRfid = async (idLeitor: number, idUso: number): Promise<void> => {
  await api.delete(`/api/rfid/leitor/${idLeitor}/uso/${idUso}`);
};

export interface LocalArmazenamento {
  id_local: number;
  codigo: string;
  localizacao: string;
  ativo: boolean;
}

export interface EventoArmazenamento {
  id_evento: number;
  id_leitor: number | null;
  id_pacote?: number;
  id_rfid?: number | null;
  acao: string;
  epc: string | null;
  produto: string;
  quantidade: number;
  lote_fabricacao?: string | null;
  data_validade: string | null;
  codigo_local: string | null;
  localizacao: string | null;
  codigo_local_origem: string | null;
  localizacao_origem: string | null;
  operador: string | null;
  setor_leitor?: string | null;
  data_hora: string;
  /** Situação atual do pacote (exclusões no histórico e Meus cadastros recentes). */
  situacao_pacote?: PacoteStatus | null;
}

type DadosLocal = Pick<LocalArmazenamento, 'codigo' | 'localizacao'>;

export const fetchLocais = async (incluirInativos = false): Promise<LocalArmazenamento[]> => {
  const response = await api.get('/api/locais', {
    params: incluirInativos ? { incluir_inativos: true } : undefined,
  });
  return response.data;
};

export const criarLocal = async (dados: DadosLocal): Promise<LocalArmazenamento> => {
  const response = await api.post('/api/locais', dados);
  return response.data;
};

export const atualizarLocal = async (id: number, dados: Partial<DadosLocal & { ativo: boolean }>): Promise<LocalArmazenamento> => {
  const response = await api.patch(`/api/locais/${id}`, dados);
  return response.data;
};

export const transferirPacote = async (dados: { id: number; idLocal: number }): Promise<void> => {
  await api.put(`/api/locais/pacote/${dados.id}`, { id_local: dados.idLocal });
};

export const fetchHistoricoLocais = async (offset: number, acao?: 'EXCLUSAO' | 'RESTAURACAO'): Promise<EventoArmazenamento[]> => {
  const response = await api.get('/api/locais/historico', { params: { offset, acao } });
  return response.data;
};

export const fetchMeusCadastrosRfid = async (): Promise<EventoArmazenamento[]> => {
  const response = await api.get('/api/locais/historico/meus-cadastros');
  return response.data;
};

export interface CadastroLeitorPendente {
  id: string;
  epc: string;
  id_leitor: number;
  id_produto: number;
  id_local: number | null;
  quantidade: number;
  setor: string | null;
  lote: string | null;
  recebido_em: string;
  produto: Pick<Produto, 'nome' | 'prazo_validade_dias'> | null;
  local_armazenamento: LocalArmazenamento | null;
}

export const fetchCadastrosLeitor = async (): Promise<CadastroLeitorPendente[]> => {
  const { data } = await api.get<CadastroLeitorPendente[]>('/api/rfid/cadastros-leitor');
  return data;
};

export const confirmarCadastroLeitor = async (
  id: string, dados: { id_local: number } & DataCadastroRfid,
) => {
  const { data } = await api.post<Awaited<ReturnType<typeof cadastrarEtiquetaRfid>>>(
    `/api/rfid/cadastros-leitor/${id}/confirmar`, dados,
  );
  return data;
};

export const descartarCadastroLeitor = async (id: string): Promise<void> => {
  await api.delete(`/api/rfid/cadastros-leitor/${id}`);
};

export const fetchPacotesDoLocal = async (
  id: number, offset: number,
): Promise<{ pacotes: Pacote[]; temMais: boolean }> => {
  const response = await api.get(`/api/locais/${id}/pacotes`, { params: { offset } });
  return response.data;
};

/**
 * Cadastra uma nova etiqueta RFID de forma atômica:
 * cria pacote + associa etiqueta + registra movimentação de Entrada.
 */
/** Produto com prazo: só a fabricação. Sem prazo: validade e, se informada, a fabricação. */
type DataCadastroRfid = { data_fabricacao: string; data_validade?: never } |
  { data_validade: string; data_fabricacao?: string };

export const cadastrarEtiquetaRfid = async (dados: {
  epc: string;
  id_produto: number;
  id_local: number;
  quantidade: number;
} & DataCadastroRfid): Promise<{ pacote: Pacote; etiqueta: { id_rfid: number; epc: string; status: string } }> => {
  const response = await api.post('/api/rfid/cadastrar', dados);
  return response.data;
};

/** Lista etiquetas RFID cadastradas, com pacote, lote e produto associados. */
export const fetchEtiquetasRfid = async (): Promise<EtiquetaRfid[]> => {
  const response = await api.get('/api/rfid/etiqueta');
  return response.data;
};

/** Atualiza o status operacional de uma etiqueta RFID. */
export const atualizarStatusEtiquetaRfid = async (id: number, status: EtiquetaRfid['status']): Promise<EtiquetaRfid> => {
  const response = await api.patch(`/api/rfid/etiqueta/${id}/status`, { status });
  return response.data;
};

/** Exclusão de etiqueta RFID disponível somente pelo site para Administrador/Gerente. */
export const excluirEtiquetaRfid = async (epc: string): Promise<void> => {
  await api.delete('/api/rfid/etiqueta', { data: { epc } });
};

// --- Gestão dos leitores RFID (ESP32) ---

export type StatusAdministrativoLeitor = 'ATIVO' | 'INATIVO' | 'MANUTENÇÃO';

export interface AssociacaoLeitor {
  id_uso: number;
  id_usuario: number | null;
  operador: string;
  setor: string;
  iniciado_em: string;
  responsavel_associacao?: string | null;
}

export interface LeitorGestao {
  id_leitor: number;
  codigo_equipamento: string;
  localizacao: string;
  status: StatusAdministrativoLeitor;
  tipo_operacao: string;
  ultimo_sinal_em: string | null;
  conexao: 'ONLINE' | 'OFFLINE';
  credencial_configurada: boolean;
  permite_exclusao: boolean;
  associacao: AssociacaoLeitor | null;
}

export interface UsoHistoricoLeitor extends AssociacaoLeitor {
  encerrado_em: string | null;
  responsavel_encerramento: string | null;
}

export interface FuncionarioAssociavel {
  id_usuario: number;
  nome: string;
  perfil: string | null;
}

export interface CredencialEmitida {
  id_leitor: number;
  codigo_equipamento: string;
  chave: string;
}

export const fetchLeitoresGestao = async (): Promise<{ limite_offline_segundos: number; leitores: LeitorGestao[] }> => {
  const { data } = await api.get('/api/rfid/leitores/gestao');
  return data;
};

export const salvarLeitorRfid = async (
  { id, dados }: { id: number | null; dados: { codigo_equipamento: string; localizacao: string } },
): Promise<void> => {
  if (id === null) await api.post('/api/rfid/leitor', dados);
  else await api.put(`/api/rfid/leitor/${id}`, dados);
};

export const definirStatusLeitorRfid = async ({ id, status }: { id: number; status: StatusAdministrativoLeitor }): Promise<void> => {
  await api.patch(`/api/rfid/leitor/${id}/status`, { status });
};

export const emitirCredencialLeitorRfid = async (id: number): Promise<CredencialEmitida> => {
  const { data } = await api.post(`/api/rfid/leitor/${id}/credencial`);
  return data;
};

export const revogarCredencialLeitorRfid = async (id: number): Promise<void> => {
  await api.delete(`/api/rfid/leitor/${id}/credencial`);
};

/** Apaga o leitor sem histórico ou descarta o leitor com histórico (Administrador). */
export const excluirLeitorRfid = async (id: number): Promise<{ resultado: 'EXCLUIDO' | 'DESCARTADO'; codigo_equipamento: string }> => {
  const { data } = await api.delete(`/api/rfid/leitor/${id}`);
  return data;
};

export const definirExclusaoLeitorRfid = async ({ id, permite }: { id: number; permite: boolean }): Promise<void> => {
  await api.patch(`/api/rfid/leitor/${id}/exclusao`, { permite_exclusao: permite });
};

export const fetchFuncionariosAssociaveis = async (): Promise<FuncionarioAssociavel[]> => {
  const { data } = await api.get('/api/rfid/funcionarios-associaveis');
  return data;
};

export const fetchHistoricoUsoLeitor = async (id: number, offset = 0): Promise<{ usos: UsoHistoricoLeitor[]; tem_mais: boolean }> => {
  const { data } = await api.get(`/api/rfid/leitor/${id}/usos`, { params: { offset } });
  return data;
};

