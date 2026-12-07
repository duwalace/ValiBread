import React, { useState } from "react";
import { isAxiosError } from "axios";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Plus, Trash2, Loader2, RefreshCw, Filter, X, Search, Package, TrendingUp, TrendingDown, History, ArrowUp, ArrowDown, ArrowRightLeft, RotateCcw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { RoleBasedRender } from "@/components/RoleBasedRender";
import { Badge } from "@/components/ui/badge";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  fetchPacotes,
  fetchProdutos,
  cadastrarLoteManual,
  excluirPacoteLogico,
  updatePacoteStatus,
  fetchMovimentacoes,
  fetchLocais,
  transferirPacote,
  type Movimentacao,
  type TipoEventoHistorico,
  type Pacote,
  type PacoteStatus,
} from "@/lib/adminService";
import { toast } from "sonner";
import { formatarDataHora, formatarDia } from "@/lib/datas";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Mapeamento de status do banco → rótulo legível + cor
const STATUS_CONFIG: Record<PacoteStatus, { label: string; color: string }> = {
  EM_ESTOQUE:  { label: "Em Estoque",  color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30" },
  SEPARADO:    { label: "Separado",    color: "bg-amber-500/10 text-amber-700 dark:text-amber-200 border-amber-500/30" },
  EXPEDIDO:    { label: "Expedido",    color: "bg-sky-500/10 text-sky-700 dark:text-sky-200 border-sky-500/30" },
  EXCLUIDO:    { label: "Excluído",    color: "bg-muted text-muted-foreground border-border" },
};

// "Excluído" não é uma escolha do seletor: a exclusão lógica tem confirmação e motivo próprios.
const ALL_STATUSES = (Object.entries(STATUS_CONFIG) as [PacoteStatus, { label: string; color: string }][])
  .filter(([status]) => status !== "EXCLUIDO");

const obterSituacaoValidade = (data?: string) => {
  if (!data) return { texto: "—", classe: "text-muted-foreground", detalhe: "" };
  const [ano, mes, dia] = data.slice(0, 10).split("-").map(Number);
  const validade = new Date(ano, mes - 1, dia);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dias = Math.round((validade.getTime() - hoje.getTime()) / 86400000);
  if (dias < 0) return { texto: `Vencido há ${Math.abs(dias)} ${Math.abs(dias) === 1 ? "dia" : "dias"}`, classe: "text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/25", detalhe: "Validade expirada" };
  if (dias === 0) return { texto: "Vence hoje", classe: "text-orange-800 dark:text-orange-200 bg-orange-500/15 border-orange-500/35", detalhe: "Vencimento hoje" };
  if (dias <= 7) return { texto: `Vence em ${dias} ${dias === 1 ? "dia" : "dias"}`, classe: "text-amber-800 dark:text-amber-200 bg-amber-500/10 border-amber-500/25", detalhe: "Vencimento próximo" };
  return { texto: `Em ${dias} dias`, classe: "text-muted-foreground", detalhe: "Dentro da validade" };
};

export function InventoryPage() {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [novoLote, setNovoLote] = useState({ codigo_lote: "", id_produto: "", quantidade: "1", id_local: "", data_fabricacao: "", data_validade: "" });
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState("10");
  const [validadeAscendente, setValidadeAscendente] = useState(true);
  const [pacoteParaExcluir, setPacoteParaExcluir] = useState<number | null>(null);
  const [statusPendente, setStatusPendente] = useState<{ id: number; status: PacoteStatus } | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const retornandoAoEstoque = statusPendente?.status === "EM_ESTOQUE";
  const motivoValido = [...justificativa.trim()].length >= 8 && [...justificativa.trim()].length <= 500;
  const [pacoteParaTransferir, setPacoteParaTransferir] = useState<Pacote | null>(null);
  const [localDestino, setLocalDestino] = useState("");
  const podeGerenciar = role === "Admin" || role === "Gerente";
  // Exclusão lógica: Administrador e Gerente. A restauração fica com o Administrador (Histórico RFID).
  const podeExcluir = role === "Admin" || role === "Gerente";
  const [motivoExclusao, setMotivoExclusao] = useState("");
  const motivoExclusaoValido = [...motivoExclusao.trim()].length >= 8 && [...motivoExclusao.trim()].length <= 500;
  // Mapa de status local para feedback otimista imediato por linha
  const [localStatus, setLocalStatus] = useState<Record<number, PacoteStatus>>({});

  // Estados dos Filtros
  const [searchId, setSearchId] = useState("");
  const [filterProduto, setFilterProduto] = useState<string>("ALL");
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [filterValidade, setFilterValidade] = useState<string>("ALL");
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Contador de filtros ativos
  const activeFiltersCount = 
    (filterProduto !== "ALL" ? 1 : 0) + 
    (filterStatus !== "ALL" ? 1 : 0) + 
    (filterValidade !== "ALL" ? 1 : 0);

  const clearFilters = () => {
    setSearchId("");
    setFilterProduto("ALL");
    setFilterStatus("ALL");
    setFilterValidade("ALL");
    setCurrentPage(1);
  };

  // Fonte de dados: /api/pacote (pacote → lote → produto), com refetch automático na montagem
  const { data: pacotes, isLoading, refetch } = useQuery({
    queryKey: ['pacotes'],
    queryFn: fetchPacotes,
    staleTime: 0,          // sempre buscar dados frescos ao montar
    refetchOnMount: true,  // busca ao montar a tela
  });

  const { data: produtos } = useQuery({
    queryKey: ['produtos'],
    queryFn: fetchProdutos,
  });

  const locais = useQuery({
    queryKey: ["locais", "ativos"],
    queryFn: () => fetchLocais(),
    // Usado na troca de local e no cadastro manual de lote.
    enabled: podeGerenciar && (pacoteParaTransferir !== null || isDialogOpen),
  });
  const destinos = (locais.data ?? []).filter(
    (local) => local.id_local !== pacoteParaTransferir?.local_armazenamento?.id_local,
  );

  const fecharTransferencia = () => {
    setPacoteParaTransferir(null);
    setLocalDestino("");
  };

  const transferencia = useMutation({
    mutationFn: transferirPacote,
    onSuccess: async () => {
      fecharTransferencia();
      toast.success("Local do pacote atualizado.");
      await Promise.all(
        [["pacotes"], ["dashboard"], ["movimentacoes"], ["locais", "historico"]]
          .map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
    },
    onError: (erro) => {
      const mensagem = isAxiosError<{ erro?: string }>(erro) ? erro.response?.data?.erro : undefined;
      toast.error(mensagem || "Não foi possível transferir o pacote.");
    },
  });

  // Estados para filtros do histórico de movimentações
  const [histTipo, setHistTipo] = useState<string>("ALL");
  const [histDataInicio, setHistDataInicio] = useState("");
  const [histDataFim, setHistDataFim] = useState("");

  const { data: movimentacoes, isLoading: isLoadingMovs, refetch: refetchMovs } = useQuery({
    queryKey: ['movimentacoes', histTipo, histDataInicio, histDataFim],
    queryFn: () => fetchMovimentacoes({
      tipo: histTipo !== "ALL" ? histTipo as TipoEventoHistorico : undefined,
      data_inicio: histDataInicio || undefined,
      data_fim: histDataFim || undefined,
    }),
    staleTime: 0,
    enabled: role === "Admin" || role === "Gerente",
  });

  // Mutação: atualiza pacote.status via PATCH /api/pacote/:id/status
  const updateStatusMutation = useMutation({
    mutationFn: updatePacoteStatus,
    onSuccess: (updatedPacote) => {
      // Atualiza o cache de pacotes cirurgicamente sem re-fetch
      queryClient.setQueryData(['pacotes'], (old: Pacote[] | undefined) =>
        old
          ? old.map((p) => (p.id_pacote === updatedPacote.id_pacote ? { ...p, ...updatedPacote } : p))
          : old
      );
      // Limpa o override local — o cache já tem o valor correto do servidor
      setLocalStatus((prev) => {
        const next = { ...prev };
        delete next[updatedPacote.id_pacote];
        return next;
      });
      // Aguarda 300ms para o banco confirmar o registro de movimentação
      // antes de disparar o refetch — evita race condition em cliques rápidos
      setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['movimentacoes'] });
      }, 300);
      toast.success("Status atualizado com sucesso!");
    },
    onError: (err: any, variables) => {
      // Reverte o optimistic update em caso de erro
      setLocalStatus((prev) => {
        const next = { ...prev };
        delete next[variables.id];
        return next;
      });
      const msg = err?.response?.data?.erro || err?.message || "Erro ao atualizar status";
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: excluirPacoteLogico,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pacotes'] });
      toast.success("Pacote excluído. O registro continua no histórico.");
    },
    onError: (err: any) => toast.error(err.response?.data?.erro || "Erro ao excluir pacote"),
  });

  const createMutation = useMutation({
    // Lote, pacote, Entrada e histórico são gravados juntos no banco, como no cadastro pelo leitor.
    mutationFn: cadastrarLoteManual,
    onSuccess: () => {
      [["pacotes"], ["dashboard"], ["movimentacoes"], ["locais", "historico"]]
        .forEach((queryKey) => queryClient.invalidateQueries({ queryKey }));
      setIsDialogOpen(false);
      setNovoLote({ codigo_lote: "", id_produto: "", quantidade: "1", id_local: "", data_fabricacao: "", data_validade: "" });
      toast.success("Novo lote criado com sucesso");
    },
    onError: (err: any) => toast.error(err.response?.data?.erro || "Erro ao criar novo lote"),
  });

  const handleStatusChange = (pacoteId: number, newStatus: PacoteStatus, motivo?: string, aoConcluir?: () => void) => {
    // Feedback otimista imediato — interface responde antes da rede
    setLocalStatus((prev) => ({ ...prev, [pacoteId]: newStatus }));
    updateStatusMutation.mutate({ id: pacoteId, status: newStatus, justificativa: motivo }, { onSuccess: aoConcluir });
  };

  const handleDelete = (id: number) => setPacoteParaExcluir(id);

  const confirmarExclusao = () => {
    if (pacoteParaExcluir === null) return;
    if (!motivoExclusaoValido) return;
    deleteMutation.mutate({ id: pacoteParaExcluir, motivo: motivoExclusao.trim() }, {
      onSuccess: () => { setPacoteParaExcluir(null); setMotivoExclusao(""); },
    });
  };

  const solicitarAlteracaoStatus = (pacoteId: number, novoStatus: PacoteStatus) => {
    if (novoStatus === "EXPEDIDO" || novoStatus === "EM_ESTOQUE") {
      setJustificativa("");
      setStatusPendente({ id: pacoteId, status: novoStatus });
      return;
    }
    handleStatusChange(pacoteId, novoStatus);
  };

  const confirmarAlteracaoStatus = () => {
    if (!statusPendente || updateStatusMutation.isPending || (retornandoAoEstoque && !motivoValido)) return;
    const motivo = retornandoAoEstoque ? justificativa.trim() : undefined;
    handleStatusChange(statusPendente.id, statusPendente.status, motivo, () => {
      setStatusPendente(null);
      if (motivo) void queryClient.invalidateQueries({ queryKey: ["auditoria", "eventos"] });
    });
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!novoLote.id_produto) {
      toast.error("Por favor, selecione um produto.");
      return;
    }
    if (!novoLote.id_local) {
      toast.error("Selecione o local de armazenamento.");
      return;
    }
    createMutation.mutate({
      codigo_lote: novoLote.codigo_lote,
      id_produto: Number(novoLote.id_produto),
      quantidade: Number(novoLote.quantidade),
      id_local: Number(novoLote.id_local),
      data_fabricacao: novoLote.data_fabricacao ? novoLote.data_fabricacao : undefined,
      data_validade: novoLote.data_validade ? novoLote.data_validade : undefined,
    });
  };

  // --- Filtragem Frontend ---
  const filteredPacotes = React.useMemo(() => {
    if (!pacotes) return [];
    
    return pacotes.filter((item) => {
      // Filtro de ID Pacote, Lote ou Produto
      if (searchId) {
        const query = searchId.toLowerCase();
        const matchId = item.id_pacote.toString().includes(query);
        const matchLote = item.lote?.codigo_lote?.toLowerCase().includes(query);
        const matchProduto = item.lote?.produto?.nome?.toLowerCase().includes(query);
        
        const matchLocal = [item.local_armazenamento?.codigo, item.local_armazenamento?.localizacao, item.setor]
          .some((valor) => valor?.toLowerCase().includes(query));
        if (!matchId && !matchLote && !matchProduto && !matchLocal) {
          return false;
        }
      }
      
      // Filtro de Produto — compara pelo nome do produto (que é o que o select usa como valor)
      if (filterProduto !== "ALL") {
        const nomeProdutoFiltrado = produtos?.find(p => p.id_produto.toString() === filterProduto)?.nome;
        if (item.lote?.produto?.nome !== nomeProdutoFiltrado) return false;
      }

      // Filtro de Status
      const currentStatus = localStatus[item.id_pacote] ?? item.status;
      if (filterStatus !== "ALL" && currentStatus !== filterStatus) {
        return false;
      }

      // Filtro de Validade
      if (filterValidade !== "ALL") {
        if (!item.lote?.data_validade) return false;
        
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        const validade = new Date(item.lote.data_validade + "T00:00:00");
        const diffDias = Math.ceil((validade.getTime() - hoje.getTime()) / (1000 * 3600 * 24));
        
        if (filterValidade === "VENCIDOS" && diffDias >= 0) return false;
        if (filterValidade === "VENCENDO_7_DIAS" && (diffDias < 0 || diffDias > 7)) return false;
      }

      return true;
    });
  }, [pacotes, searchId, filterProduto, filterStatus, filterValidade, localStatus]);

  // Ordenação FEFO aplicada sobre todos os pacotes filtrados, antes da paginação.
  const pacotesOrdenados = React.useMemo(() => {
    return [...filteredPacotes].sort((a, b) => {
      const validadeA = a.lote?.data_validade || null;
      const validadeB = b.lote?.data_validade || null;
      if (!validadeA && !validadeB) return b.id_pacote - a.id_pacote;
      if (!validadeA) return 1;
      if (!validadeB) return -1;
      const comparacao = validadeA.localeCompare(validadeB);
      return (validadeAscendente ? comparacao : -comparacao) || b.id_pacote - a.id_pacote;
    });
  }, [filteredPacotes, validadeAscendente]);

  // --- Paginação ---
  const totalItems = pacotesOrdenados.length;
  const pageSize = Number(itemsPerPage);
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const paginatedItems = pacotesOrdenados.slice(startIndex, startIndex + pageSize);

  return (
    <div className="space-y-6">
      {/* Header fixo acima das abas */}
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">{role === "Operador" ? "Consulta de Estoque" : "Gestão de Estoque"}</h2>
        <p className="text-sm text-muted-foreground mt-1">
          {role === "Operador"
            ? "Consulte os pacotes, seus locais e status. Confirme o recebimento na tela de Cadastro RFID."
            : "Gerencie os pacotes do inventário e acompanhe o histórico de movimentações."}
        </p>
      </div>

      <Tabs defaultValue="estoque" className="w-full">
        <TabsList className="mb-5">
          <TabsTrigger value="estoque" className="gap-2">
            <Package className="w-4 h-4" />
            Estoque
          </TabsTrigger>
          {(role === "Admin" || role === "Gerente") && (
            <TabsTrigger value="historico" className="gap-2">
              <History className="w-4 h-4" />
              Histórico
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="estoque" className="mt-0">
        <div className="mb-4 grid w-full gap-3 lg:flex lg:flex-wrap lg:items-start lg:justify-between">

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          
          {/* Busca por ID do Pacote */}
          <div className="relative w-full max-w-full sm:w-[280px]">
            <Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Buscar ID, lote, local ou produto..."
              className="h-10 w-full pl-8"
              value={searchId}
              onChange={(e) => {
                setSearchId(e.target.value);
                setCurrentPage(1); // Reseta página ao buscar
              }}
            />
          </div>

          {/* Dropdown de Filtros Avançados */}
          <Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="relative h-10 gap-2">
                <Filter className="w-4 h-4" />
                Filtros
                {activeFiltersCount > 0 && (
                  <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px] bg-primary text-primary-foreground absolute -top-2 -right-2">
                    {activeFiltersCount}
                  </Badge>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain border-border bg-card p-4 shadow-xl" align="start" collisionPadding={12}>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-medium text-sm">Filtros de Estoque</h4>
                  {activeFiltersCount > 0 && (
                    <Button variant="ghost" size="sm" onClick={clearFilters} className="h-8 text-xs px-2 text-muted-foreground hover:text-foreground">
                      Limpar
                    </Button>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Produto</Label>
                  <Select value={filterProduto} onValueChange={(v) => { setFilterProduto(v); setCurrentPage(1); }}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Todos os Produtos" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os Produtos</SelectItem>
                      {produtos?.map((p) => (
                        <SelectItem key={p.id_produto} value={p.id_produto.toString()}>
                          {p.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Status do Pacote</Label>
                  <Select value={filterStatus} onValueChange={(v) => { setFilterStatus(v); setCurrentPage(1); }}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Todos os Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Todos os Status</SelectItem>
                      <SelectItem value="EM_ESTOQUE">Em Estoque</SelectItem>
                      <SelectItem value="SEPARADO">Separado</SelectItem>
                      <SelectItem value="EXPEDIDO">Expedido</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs">Validade (FEFO)</Label>
                  <Select value={filterValidade} onValueChange={(v) => { setFilterValidade(v); setCurrentPage(1); }}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Qualquer Validade" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Qualquer Validade</SelectItem>
                      <SelectItem value="VENCENDO_7_DIAS">Vencendo em até 7 dias</SelectItem>
                      <SelectItem value="VENCIDOS">Vencidos</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {(activeFiltersCount > 0 || searchId) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="h-10 gap-2 px-2 text-muted-foreground hover:text-foreground"
              title="Limpar todos os filtros"
            >
              <X className="w-4 h-4" />
            </Button>
          )}

        </div>

        <div className="flex flex-wrap items-center gap-2 lg:ml-auto lg:justify-end">
          <Button
            variant="outline"
            size="sm"
            className="h-10 gap-2"
            onClick={() => refetch()}
            disabled={isLoading}
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          <RoleBasedRender allowedRoles={["Admin", "Gerente"]}>
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              <DialogTrigger asChild>
                <Button className="h-10 gap-2">
                  <Plus className="w-4 h-4" />
                  Novo lote de produto
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[425px] bg-card border-border">
                <DialogHeader>
                  <DialogTitle>Criar lote de produto</DialogTitle>
                  <DialogDescription>O lote entra no estoque e aparece no histórico como Entrada, igual ao cadastro pelo leitor.</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleCreate} className="space-y-4 pt-4">
                  <div className="space-y-2">
                    <Label htmlFor="codigo">Código do Lote</Label>
                    <Input
                      id="codigo"
                      required
                      value={novoLote.codigo_lote}
                      onChange={(e) => setNovoLote({ ...novoLote, codigo_lote: e.target.value })}
                      className="bg-input border-border"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="produto">Produto</Label>
                    <Select
                      required
                      value={novoLote.id_produto}
                      onValueChange={(val) => setNovoLote({ ...novoLote, id_produto: val })}
                    >
                      <SelectTrigger className="bg-input border-border">
                        <SelectValue placeholder="Selecione o produto" />
                      </SelectTrigger>
                      <SelectContent>
                        {produtos?.map((p) => (
                          <SelectItem key={p.id_produto} value={p.id_produto.toString()}>
                            {p.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label htmlFor="quantidade">Quantidade (unidades)</Label>
                      <Input
                        id="quantidade"
                        type="number"
                        min={1}
                        max={999}
                        step={1}
                        required
                        value={novoLote.quantidade}
                        onChange={(e) => setNovoLote({ ...novoLote, quantidade: e.target.value })}
                        className="bg-input border-border"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="local">Local</Label>
                      <Select
                        required
                        value={novoLote.id_local}
                        onValueChange={(val) => setNovoLote({ ...novoLote, id_local: val })}
                        disabled={locais.isPending || locais.isError}
                      >
                        <SelectTrigger id="local" className="bg-input border-border">
                          <SelectValue placeholder={locais.isError ? "Erro ao carregar" : "Selecione"} />
                        </SelectTrigger>
                        <SelectContent>
                          {(locais.data ?? []).filter((local) => local.ativo !== false).map((local) => (
                            <SelectItem key={local.id_local} value={local.id_local.toString()}>
                              {local.codigo} — {local.localizacao}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="data_fabricacao">Data de Fabricação (Opcional)</Label>
                    <Input
                      id="data_fabricacao"
                      type="date"
                      value={novoLote.data_fabricacao}
                      onChange={(e) => setNovoLote({ ...novoLote, data_fabricacao: e.target.value })}
                      className="bg-input border-border dark:[&::-webkit-calendar-picker-indicator]:invert dark:[&::-webkit-calendar-picker-indicator]:opacity-70"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="data_validade">Data de Validade (Opcional)</Label>
                    <Input
                      id="data_validade"
                      type="date"
                      value={novoLote.data_validade}
                      onChange={(e) => setNovoLote({ ...novoLote, data_validade: e.target.value })}
                      className="bg-input border-border dark:[&::-webkit-calendar-picker-indicator]:invert dark:[&::-webkit-calendar-picker-indicator]:opacity-70"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-4">
                    <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={createMutation.isPending}>
                      {createMutation.isPending ? "Criando..." : "Criar Lote"}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </RoleBasedRender>
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-lg border border-border bg-card">
        <Table>
          <TableHeader className="bg-secondary/50">
            <TableRow className="hover:bg-transparent border-border">
              <TableHead className="font-medium">Lote do produto</TableHead>
              <TableHead className="font-medium">Local de armazenamento</TableHead>
              <TableHead className="font-medium">Produto</TableHead>
              <TableHead className="font-medium">Quantidade</TableHead>
              <TableHead className="font-medium">ID Pacote</TableHead>
              <TableHead className="font-medium" aria-sort={validadeAscendente ? "ascending" : "descending"}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-3 h-8 gap-1.5 px-3 font-medium text-muted-foreground hover:text-foreground"
                  onClick={() => { setValidadeAscendente((atual) => !atual); setCurrentPage(1); }}
                  title={validadeAscendente ? "Ordenado: vencimento mais próximo primeiro" : "Ordenado: vencimento mais distante primeiro"}
                >
                  Data de validade
                  {validadeAscendente
                    ? <ArrowUp className="h-3.5 w-3.5" />
                    : <ArrowDown className="h-3.5 w-3.5" />}
                </Button>
              </TableHead>
              <TableHead className="font-medium w-[180px]">Status</TableHead>
              {(role === "Admin" || role === "Gerente") && (
                <TableHead className="font-medium text-right">Ações</TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={podeGerenciar ? 8 : 7} className="h-24 text-center">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-primary" />
                </TableCell>
              </TableRow>
            ) : !filteredPacotes || filteredPacotes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={podeGerenciar ? 8 : 7} className="h-24 text-center text-muted-foreground">
                  {(searchId || activeFiltersCount > 0) 
                    ? "Nenhum pacote encontrado com os filtros fornecidos." 
                    : "Nenhum pacote encontrado no sistema."}
                </TableCell>
              </TableRow>
            ) : (
              paginatedItems.map((item) => {
                // Usa o status local (otimista) se existir, senão usa o dado do servidor
                const currentStatus = (localStatus[item.id_pacote] ?? item.status) as PacoteStatus;
                const statusConfig = STATUS_CONFIG[currentStatus];
                const lote = item.lote;

                return (
                  <TableRow key={item.id_pacote} className="h-[52px] border-border hover:bg-secondary/30 transition-colors">
                    <TableCell className="py-2 font-mono text-xs font-semibold text-foreground">
                      {lote?.codigo_lote ?? "—"}
                    </TableCell>
                    <TableCell className="py-2 text-sm">
                      {item.local_armazenamento
                        ? `${item.local_armazenamento.codigo} — ${item.local_armazenamento.localizacao}`
                        : item.setor || "—"}
                    </TableCell>
                    <TableCell className="py-2 text-sm font-medium">
                      {lote?.produto?.nome ?? "Desconhecido"}
                    </TableCell>
                    <TableCell className="py-2 text-sm tabular-nums">{item.quantidade ?? "—"}</TableCell>
                    <TableCell className="py-2 text-sm font-medium text-foreground/80 tabular-nums">
                      #{item.id_pacote}
                    </TableCell>
                    <TableCell className="py-2">
                      {lote?.data_validade ? (() => {
                        const situacao = obterSituacaoValidade(lote.data_validade);
                        return (
                          <div className="flex flex-col items-start gap-0.5">
                            <span className="text-xs font-medium text-foreground">
                              {new Date(lote.data_validade + "T00:00:00").toLocaleDateString("pt-BR")}
                            </span>
                            <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${situacao.classe}`} title={situacao.detalhe}>
                              {situacao.texto}
                            </span>
                          </div>
                        );
                      })() : <span className="text-sm text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>
                      {(role === "Admin" || role === "Gerente") ? (
                        <Select
                          value={currentStatus}
                          onValueChange={(val) => solicitarAlteracaoStatus(item.id_pacote, val as PacoteStatus)}
                          disabled={updateStatusMutation.isPending && localStatus[item.id_pacote] !== undefined}
                        >
                          <SelectTrigger className={`h-7 w-[136px] border text-xs font-semibold shadow-none focus:ring-1 focus:ring-primary ${statusConfig?.color ?? "bg-muted text-muted-foreground border-border"}`} title="Alterar status do pacote">
                            <SelectValue placeholder="Selecione..." />
                          </SelectTrigger>
                          <SelectContent>
                            {ALL_STATUSES.map(([value, { label }]) => (
                              <SelectItem key={value} value={value}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Badge
                          variant="outline"
                          className={statusConfig?.color ?? "bg-muted text-muted-foreground border-border"}
                        >
                          {statusConfig?.label ?? currentStatus ?? "Indefinido"}
                        </Badge>
                      )}
                    </TableCell>

                    {(role === "Admin" || role === "Gerente") && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {currentStatus !== "EXPEDIDO" && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setPacoteParaTransferir(item)}
                              disabled={transferencia.isPending}
                              title="Alterar local de armazenamento"
                              aria-label={`Alterar local do pacote ${item.id_pacote}`}
                            >
                              <ArrowRightLeft className="h-4 w-4" />
                            </Button>
                          )}
                          {podeExcluir && <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(item.id_pacote)}
                            disabled={deleteMutation.isPending}
                            className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-destructive/40"
                            title="Excluir pacote"
                            aria-label={`Excluir pacote ${item.id_pacote}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>

        {/* Rodapé da Tabela: Paginação */}
        {totalItems > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between px-4 py-3 border-t border-border bg-secondary/10 gap-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="text-xs text-muted-foreground">
                Mostrando{" "}
                <span className="font-medium text-foreground">{startIndex + 1}</span> a{" "}
                <span className="font-medium text-foreground">
                  {Math.min(startIndex + pageSize, totalItems)}
                </span>{" "}
                de <span className="font-medium text-foreground">{totalItems}</span> pacotes
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="estoque-page-size" className="text-xs text-muted-foreground whitespace-nowrap">Itens por página</label>
                <Select value={itemsPerPage} onValueChange={(valor) => { setItemsPerPage(valor); setCurrentPage(1); }}>
                  <SelectTrigger id="estoque-page-size" className="h-8 w-[76px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs border-border/50 bg-background hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safeCurrentPage === 1}
              >
                Anterior
              </Button>
              <div className="text-xs font-medium text-muted-foreground px-2">
                Página <span className="text-foreground">{safeCurrentPage}</span> de {totalPages}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs border-border/50 bg-background hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage === totalPages}
              >
                Próximo
              </Button>
            </div>
          </div>
        )}
      </div>
      </TabsContent>

      {/* ── ABA: HISTÓRICO DE MOVIMENTAÇÕES — GESTÃO ──────────────────── */}
      {(role === "Admin" || role === "Gerente") && (
      <TabsContent value="historico">
        <div className="space-y-4">
          {/* Filtros */}
          <div className="flex flex-wrap gap-3 items-end">
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">Tipo</label>
              <Select value={histTipo} onValueChange={setHistTipo}>
                <SelectTrigger className="h-9 w-[160px] text-sm">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Todos</SelectItem>
                  <SelectItem value="Entrada">Entrada</SelectItem>
                  <SelectItem value="Saída">Saída</SelectItem>
                  <SelectItem value="Transferência">Transferência</SelectItem>
                  <SelectItem value="Exclusão">Exclusão</SelectItem>
                  <SelectItem value="Restauração">Restauração</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">Data Início</label>
              <Input type="date" className="h-9 w-[160px]" value={histDataInicio} onChange={(e) => setHistDataInicio(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-muted-foreground">Data Fim</label>
              <Input type="date" className="h-9 w-[160px]" value={histDataFim} onChange={(e) => setHistDataFim(e.target.value)} />
            </div>
            <Button variant="outline" size="sm" className="h-9 gap-2" onClick={() => refetchMovs()} disabled={isLoadingMovs}>
              <RefreshCw className={`w-4 h-4 ${isLoadingMovs ? 'animate-spin' : ''}`} />
              Atualizar
            </Button>
            {(histTipo !== "ALL" || histDataInicio || histDataFim) && (
              <Button variant="ghost" size="sm" className="h-9 text-xs text-muted-foreground" onClick={() => { setHistTipo("ALL"); setHistDataInicio(""); setHistDataFim(""); }}>
                <X className="w-3.5 h-3.5 mr-1" />Limpar filtros
              </Button>
            )}
          </div>

          {/* Tabela de Movimentações */}
          <div className="border border-border rounded-lg bg-card overflow-hidden">
            <Table>
              <TableHeader className="bg-secondary/50">
                <TableRow className="border-border">
                  <TableHead className="font-medium">Tipo</TableHead>
                  <TableHead className="font-medium">Pacote</TableHead>
                  <TableHead className="font-medium">Produto / Lote</TableHead>
                  <TableHead className="font-medium">Fabricação</TableHead>
                  <TableHead className="font-medium">Data / Hora</TableHead>
                  <TableHead className="font-medium">Usuário</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoadingMovs ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto text-primary" />
                    </TableCell>
                  </TableRow>
                ) : !movimentacoes || movimentacoes.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                      Nenhuma movimentação encontrada para os filtros selecionados.
                    </TableCell>
                  </TableRow>
                ) : (
                  movimentacoes.map((mov) => {
                    const tipo = mov.tipo_movimentacao;
                    const tipoColor = tipo === 'Entrada' ? 'text-emerald-500' : tipo === 'Saída' ? 'text-rose-500'
                      : tipo === 'Exclusão' ? 'text-destructive' : tipo === 'Restauração' ? 'text-amber-500' : 'text-sky-500';
                    const TipoIcon = tipo === 'Entrada' ? TrendingUp : tipo === 'Saída' ? TrendingDown
                      : tipo === 'Exclusão' ? Trash2 : tipo === 'Restauração' ? RotateCcw : ArrowRightLeft;
                    return (
                      <TableRow key={mov.id_movimentacao} className="border-border hover:bg-secondary/30 transition-colors">
                        <TableCell>
                          <span className={`flex items-center gap-1.5 font-medium text-sm ${tipoColor}`}>
                            <TipoIcon className="w-3.5 h-3.5" />
                            {tipo}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">#{mov.id_pacote}</TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="text-sm font-medium">{mov.pacote?.lote?.produto?.nome ?? '—'}</span>
                            <span className="text-xs text-muted-foreground">{mov.pacote?.lote?.codigo_lote ?? ''}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                          {formatarDia(mov.pacote?.data_fabricacao ?? mov.pacote?.lote?.data_fabricacao)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                          {formatarDataHora(mov.data_hora)}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="text-sm">{mov.usuario?.nome ?? <span className="italic text-muted-foreground/50">Sistema</span>}</span>
                            {mov.usuario?.email && <span className="text-xs text-muted-foreground">{mov.usuario.email}</span>}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </TabsContent>
      )}
      </Tabs>

      <Dialog open={podeGerenciar && pacoteParaTransferir !== null} onOpenChange={(aberto) => { if (!aberto && !transferencia.isPending) fecharTransferencia(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterar local do pacote #{pacoteParaTransferir?.id_pacote}</DialogTitle>
            <DialogDescription>
              Local atual {pacoteParaTransferir?.local_armazenamento?.localizacao ?? pacoteParaTransferir?.setor ?? "a definir"}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="local-pacote-destino">Local de destino</Label>
            <Select value={localDestino} onValueChange={setLocalDestino} disabled={locais.isPending || locais.isError || !destinos.length || transferencia.isPending}>
              <SelectTrigger id="local-pacote-destino">
                <SelectValue placeholder={locais.isPending ? "Carregando locais..." : destinos.length ? "Selecione o destino" : "Nenhum destino disponível"} />
              </SelectTrigger>
              <SelectContent>
                {destinos.map((local) => (
                  <SelectItem key={local.id_local} value={String(local.id_local)}>{local.codigo} — {local.localizacao}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {locais.isError && <Button type="button" size="sm" variant="outline" onClick={() => void locais.refetch()}>Tentar carregar os locais novamente</Button>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fecharTransferencia} disabled={transferencia.isPending}>Cancelar</Button>
            <Button type="button" disabled={transferencia.isPending || locais.isError || !destinos.some((local) => String(local.id_local) === localDestino)}
              onClick={() => pacoteParaTransferir && transferencia.mutate({ id: pacoteParaTransferir.id_pacote, idLocal: Number(localDestino) })}>
              {transferencia.isPending ? "Salvando..." : "Salvar novo local"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={podeExcluir && pacoteParaExcluir !== null} onOpenChange={(aberto) => { if (!aberto && !deleteMutation.isPending) { setPacoteParaExcluir(null); setMotivoExclusao(""); } }}>
        <AlertDialogContent className="border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir pacote #{pacoteParaExcluir}?</AlertDialogTitle>
            <AlertDialogDescription>
              O pacote sai do estoque, dos indicadores e dos alertas, e a etiqueta RFID fica inativa.
              O registro, o produto e o histórico continuam preservados. Só o Administrador pode restaurar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="motivo-exclusao">Motivo da exclusão</Label>
            <Textarea id="motivo-exclusao" maxLength={500} value={motivoExclusao} disabled={deleteMutation.isPending}
              placeholder="Ex. Embalagem danificada no recebimento" onChange={(evento) => setMotivoExclusao(evento.target.value)} />
            <p className="text-xs text-muted-foreground">Entre 8 e 500 caracteres. Fica registrado na auditoria.</p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(evento) => { evento.preventDefault(); confirmarExclusao(); }}
              disabled={deleteMutation.isPending || !motivoExclusaoValido}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? "Excluindo..." : "Confirmar exclusão"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={statusPendente !== null} onOpenChange={(aberto) => { if (!aberto && !updateStatusMutation.isPending) setStatusPendente(null); }}>
        <AlertDialogContent className="border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>{retornandoAoEstoque ? "Confirmar retorno ao estoque" : "Confirmar expedição"} do pacote #{statusPendente?.id}?</AlertDialogTitle>
            <AlertDialogDescription>
              {retornandoAoEstoque
                ? "A justificativa será registrada na auditoria junto com a mudança de status."
                : "O pacote será marcado como expedido e uma movimentação de saída será registrada no histórico. Confirme somente se o pacote realmente saiu do estoque."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {retornandoAoEstoque && (
            <div className="space-y-2">
              <Label htmlFor="justificativa-retorno">Justificativa do retorno</Label>
              <Textarea id="justificativa-retorno" value={justificativa} maxLength={500} disabled={updateStatusMutation.isPending}
                onChange={e => setJustificativa(e.target.value)} aria-describedby="justificativa-retorno-ajuda" />
              <p id="justificativa-retorno-ajuda" className="text-xs text-muted-foreground">Informe de 8 a 500 caracteres.</p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateStatusMutation.isPending}>Voltar</AlertDialogCancel>
            <AlertDialogAction disabled={updateStatusMutation.isPending || (retornandoAoEstoque && !motivoValido)} onClick={event => {
              event.preventDefault();
              confirmarAlteracaoStatus();
            }}>
              {updateStatusMutation.isPending ? "Confirmando…" : retornandoAoEstoque ? "Confirmar retorno" : "Confirmar expedição"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
