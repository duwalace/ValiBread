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
}

export const consultarEpcAvulso = async (epc: string) => {
  const { data } = await api.get<Pick<RfidScan, 'epc' | 'ja_cadastrado' | 'pacote'>>(
    '/api/rfid/scan/consulta', { params: { epc } },
  );
  return data;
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

export type PacoteStatus = 'EM_ESTOQUE' | 'SEPARADO' | 'EXPEDIDO';

export interface Pacote {
  id_pacote: number;
  status: PacoteStatus;
  quantidade?: number;
  setor?: string | null;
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

export interface Movimentacao {
  id_movimentacao: number;
  tipo_movimentacao: TipoMovimentacao;
  data_hora: string;
  id_pacote: number;
  id_usuario: number | null;
  pacote?: {
    id_pacote: number;
    status: PacoteStatus;
    lote?: {
      codigo_lote: string;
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

export const updatePacoteStatus = async ({ id, status, justificativa }: { id: number; status: PacoteStatus; justificativa?: string }): Promise<Pacote> => {
  const response = await api.patch(`/api/pacote/${id}/status`, { status, justificativa });
  return response.data;
};

export const deletePacote = async (id: number): Promise<void> => {
  await api.delete(`/api/pacote/${id}`);
};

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
  tipo?: TipoMovimentacao;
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

export const fetchLeitoresVinculadosRfid = async (): Promise<StatusLeitorRfid[]> => {
  const response = await api.get('/api/rfid/leitores-vinculados');
  return response.data;
};

export interface LocalArmazenamento {
  id_local: number;
  codigo: string;
  localizacao: string;
  ativo: boolean;
}

export interface EventoArmazenamento {
  id_evento: number;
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
  data_hora: string;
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

export const fetchHistoricoLocais = async (offset: number): Promise<EventoArmazenamento[]> => {
  const response = await api.get('/api/locais/historico', { params: { offset } });
  return response.data;
};

export const fetchMeusCadastrosRfid = async (): Promise<EventoArmazenamento[]> => {
  const response = await api.get('/api/locais/historico/meus-cadastros');
  return response.data;
};

export interface CadastroLeitorPendente {
  id: string;
  epc: string;
  id_produto: number;
  quantidade: number;
  setor: string;
  lote: string;
  recebido_em: string;
  produto: Pick<Produto, 'nome' | 'prazo_validade_dias'> | null;
}

export const fetchCadastrosLeitor = async (): Promise<CadastroLeitorPendente[]> => {
  const { data } = await api.get('/api/rfid/cadastros-leitor');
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
type DataCadastroRfid = { data_fabricacao: string; data_validade?: never } |
  { data_validade: string; data_fabricacao?: never };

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

