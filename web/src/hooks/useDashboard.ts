import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import api from '@/lib/api';

// ── Tipos ──────────────────────────────────────────────────────
export interface GrupoValidade {
  nome: string;
  quantidade: number;
  cor: string;
}

export interface AlertaValidade {
  totalCriticos: number;
  grupos: GrupoValidade[];
  /** Pacotes que já venceram com validade dentro do mês atual. */
  vencidosMes?: number;
}

export interface ItensVencidos {
  totalVencidos: number;
  grupos: GrupoValidade[];
}

export interface MovimentacaoSemana {
  nome: string;
  entradas: number;
  saidas: number;
}

export interface ItemInventario {
  idPacote: number;
  tagRfid: string;
  nome: string;
  lote: string;
  quantidade: number | null;
  dataFabricacao: string;
  dataValidade: string;
  diasRestantes: number | null;
  status: string;
  critico: boolean;
  highlight: boolean;
}

export interface AlertaRecente {
  id_alerta: number;
  tipo_alerta: string;
  mensagem: string;
  data_hora: string;
}

export interface DashboardData {
  visaoGeral: {
    totalItens: number;
    marcadosEntrega: number;
  };
  alertaValidade: AlertaValidade;
  itensVencidos: ItensVencidos;
  movimentacaoMes: MovimentacaoSemana[];
  inventarioAtivoFEFO: ItemInventario[];
  alertasRecentes: AlertaRecente[];
  totalAlertasRegistrados: number;
  geradoEm: string;
}

export interface FiltrosDashboard {
  categoria?: string;
  lote?: string;
  dataFabricacaoInicio?: string;
  dataFabricacaoFim?: string;
  dataValidadeInicio?: string;
  dataValidadeFim?: string;
  tagRfid?: string;
}

// ── Hook ───────────────────────────────────────────────────────
export const useDashboard = (filtros: FiltrosDashboard = {}) => {
  const { user } = useAuth();
  return useQuery<DashboardData>({
    queryKey: ['dashboard', 'estoque', user?.id, filtros],
    queryFn: async ({ signal }) => {
      const params = Object.fromEntries(
        Object.entries(filtros).filter(([, v]) => v !== undefined && v !== '')
      );
      const { data } = await api.get('/api/dashboard', { params, signal });
      return data;
    },
    refetchInterval: 60_000,
    retry: 1,
  });
};
