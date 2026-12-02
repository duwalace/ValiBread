import { useState, useEffect, useRef, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { CadastroLeitorPanel, chaveFilaLeitor } from "./CadastroLeitorPanel";
import { DataCadastroRfid, fabricacaoOpcionalValida } from "./DataCadastroRfid";
import { UsoLeitorPanel } from "./UsoLeitorPanel";
import { SituacaoEtiquetaPanel } from "./SituacaoEtiquetaPanel";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fetchProdutos,
  fetchLocais,
  fetchMeusCadastrosRfid,
  cadastrarEtiquetaRfid,
  consultarEpcAvulso,
  fetchLeitoresDisponiveisRfid,
  type RfidScan,
  type Produto,
  type StatusLeitorRfid,
} from "@/lib/adminService";
import {
  Wifi,
  WifiOff,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  Clock,
  PackagePlus,
  Loader2,
  Tag,
  RefreshCw,
  History,
} from "lucide-react";

// ── Helpers ──────────────────────────────────────────────────────

const calcularDiasRestantes = (data?: string): number | null => {
  if (!data) return null;
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const validade = new Date(data + "T00:00:00");
  return Math.ceil((validade.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));
};

const formatarData = (data?: string) => {
  if (!data) return "Sem validade";
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
};

const getBadgeValidade = (dias: number | null) => {
  if (dias === null) return { label: "Sem validade", cls: "bg-muted text-muted-foreground border-border" };
  if (dias < 0) return { label: `Vencido há ${Math.abs(dias)}d`, cls: "bg-red-500/15 text-red-500 border-red-500/30" };
  if (dias <= 3) return { label: `${dias}d restantes ⚠️`, cls: "bg-red-500/15 text-red-500 border-red-500/30" };
  if (dias <= 7) return { label: `${dias}d restantes`, cls: "bg-amber-500/15 text-amber-500 border-amber-500/30" };
  return { label: `${dias}d restantes`, cls: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30" };
};

const origemLeitura: Record<NonNullable<RfidScan["origem"]>, string> = {
  menu: "Lida no menu do leitor",
  leitura: "Lida no modo Leitura",
  saida: "Lida no modo Saída",
  exclusao: "Lida no modo Exclusão",
  cadastro: "Enviada pelo modo Cadastro",
};

// Situação atual do pacote em "Meus cadastros recentes".
const situacaoCadastro: Record<string, { label: string; cls: string; icone: React.ReactNode }> = {
  EM_ESTOQUE: { label: "Em estoque", cls: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", icone: <CheckCircle2 className="w-2.5 h-2.5 mr-1" /> },
  SEPARADO: { label: "Separado", cls: "bg-amber-500/10 text-amber-500 border-amber-500/20", icone: <Clock className="w-2.5 h-2.5 mr-1" /> },
  EXPEDIDO: { label: "Expedido", cls: "bg-muted text-muted-foreground border-border", icone: null },
  EXCLUIDO: { label: "Excluído", cls: "bg-muted text-muted-foreground border-border", icone: null },
};

// ── Componente principal ─────────────────────────────────────────

export function CadastroEtiquetaPage() {
  const queryClient = useQueryClient();
  const { user, role } = useAuth();
  const [modo, setModo] = useState("leitor");
  const leituraAvulsa = modo === "avulsa";
  const [ultimoLeitor, setUltimoLeitor] = useState<number | null>(null);
  const [epcManual, setEpcManual] = useState("");

  // Estado real do leitor físico: atualizado pelo heartbeat da ESP32.
  const {
    data: leitoresDisponiveis = [],
    isError: erroStatusLeitor,
    isPending: carregandoLeitores,
  } = useQuery<StatusLeitorRfid[]>({
    queryKey: ["status-leitor-rfid", user?.id],
    queryFn: fetchLeitoresDisponiveisRfid,
    enabled: !!user,
    refetchInterval: 5000,
    retry: 1,
  });
  // Gestão escolhe qual leitor acompanhar; null = só o leitor associado à própria conta.
  const gestao = role === "Admin" || role === "Gerente";
  const [leitorAcompanhado, setLeitorAcompanhado] = useState("meu");
  const acompanhadoRef = useRef<number | null>(null);
  const statusLeitor = leitoresDisponiveis.find((leitor) => leitor.id_leitor === ultimoLeitor)
    ?? leitoresDisponiveis.find((leitor) => leitor.online)
    ?? leitoresDisponiveis[0];

  // Estado da conexão WebSocket
  const [socketStatus, setSocketStatus] = useState<"connecting" | "connected" | "reconnecting" | "disconnected">("connecting");
  const socketRef = useRef<Socket | null>(null);

  // Leitura atual recebida via WebSocket
  const [leituraAtual, setLeituraAtual] = useState<RfidScan | null>(null);
  const leituraAtualRef = useRef<RfidScan | null>(null);
  const cadastroEmAndamentoRef = useRef(false);
  const atualizarLeituraAtual = useCallback((leitura: RfidScan | null) => {
    leituraAtualRef.current = leitura;
    setLeituraAtual(leitura);
  }, []);
  const [scanPulse, setScanPulse] = useState(false);
  const [simulacaoAtiva, setSimulacaoAtiva] = useState(false);

  // Formulário
  const [produtoId, setProdutoId] = useState<string>("");
  const [localId, setLocalId] = useState("");
  const [quantidade, setQuantidade] = useState("");
  const [validade, setValidade] = useState("");
  const [fabricacao, setFabricacao] = useState("");
  // Uma nova etiqueta só substitui a atual se o formulário de cadastro não estiver em uso.
  const formularioEmUsoRef = useRef(false);
  useEffect(() => {
    formularioEmUsoRef.current = !!(produtoId || localId || quantidade || validade || fabricacao);
  }, [produtoId, localId, quantidade, validade, fabricacao]);

  // Situação real da etiqueta (cadastro, pacote e envio pendente) consultada no servidor.
  const epcConsulta = leituraAtual && !simulacaoAtiva ? leituraAtual.epc : null;
  const situacaoQuery = useQuery({
    queryKey: ["rfid-situacao", epcConsulta],
    queryFn: () => consultarEpcAvulso(epcConsulta as string),
    enabled: !!epcConsulta,
    retry: 1,
  });
  const situacao = epcConsulta ? situacaoQuery.data : undefined;
  // Etiqueta livre: nova ou com o produto anterior fora do estoque (expedido ou excluído).
  const novaTag = simulacaoAtiva || (!!situacao
    && (situacao.pode_cadastrar ?? (!situacao.ja_cadastrado && !situacao.envio_pendente)));
  const reutilizacao = novaTag && !!situacao?.ja_cadastrado;

  const {
    data: historico = [],
    isPending: carregandoHistorico,
    isError: erroHistorico,
    refetch: recarregarHistorico,
  } = useQuery({
    queryKey: ["locais", "historico", "meus-cadastros", user?.id],
    queryFn: fetchMeusCadastrosRfid,
    enabled: !!user,
    retry: 1,
  });

  // ── Produtos
  const {
    data: produtos = [],
    isLoading: isLoadingProdutos,
    isError: erroProdutos,
    refetch: recarregarProdutos,
  } = useQuery<Produto[]>({
    queryKey: ["produtos"],
    queryFn: fetchProdutos,
    enabled: leituraAvulsa,
    retry: 1,
  });

  const {
    data: locais = [],
    isLoading: isLoadingLocais,
    isError: erroLocais,
    refetch: recarregarLocais,
  } = useQuery({
    queryKey: ["locais", "ativos"],
    queryFn: () => fetchLocais(),
    retry: 1,
  });

  const resetarFormulario = useCallback(() => {
    setProdutoId("");
    setLocalId("");
    setQuantidade("");
    setValidade("");
    setFabricacao("");
  }, []);

  // Mantém a captura avulsa ativa enquanto o operador revisa a fila do leitor de mão.
  useEffect(() => {
    if (!user?.id) return;
    atualizarLeituraAtual(null);
    setUltimoLeitor(null);
    const BACKEND_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";
    const socket = io(BACKEND_URL, {
      auth: (entregar) => entregar({ token: localStorage.getItem("token") }),
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });

    socketRef.current = socket;
    setSocketStatus("connecting");

    socket.on("connect", () => {
      setSocketStatus("connected");
      // As salas se perdem quando a conexão cai: volta a acompanhar o leitor escolhido.
      if (acompanhadoRef.current !== null) socket.emit("rfid:acompanhar", acompanhadoRef.current);
    });

    socket.on("disconnect", () => {
      setSocketStatus("reconnecting");
    });

    socket.on("connect_error", () => {
      setSocketStatus("reconnecting");
    });

    socket.io.on("reconnect_attempt", () => {
      setSocketStatus("reconnecting");
    });

    socket.io.on("reconnect", () => {
      setSocketStatus("connected");
    });

    socket.io.on("reconnect_failed", () => {
      setSocketStatus("disconnected");
    });

    socket.on("rfid:fila-atualizada", () => {
      void queryClient.invalidateQueries({ queryKey: chaveFilaLeitor(user.id) });
    });

    // Evento principal: novo EPC lido pelo ESP32
    socket.on("rfid:scan", (payload: RfidScan) => {
      const epc = typeof payload?.epc === "string"
        ? payload.epc.trim().replace(/\s+/g, "").toUpperCase()
        : "";
      const idLeitor = Number(payload?.id_leitor);

      // Valida o contrato recebido antes de atualizar a tela.
      if (!/^(?:[0-9A-F]{2}){4,32}$/.test(epc) || !Number.isInteger(idLeitor) || idLeitor <= 0) {
        toast.error("O servidor enviou uma leitura RFID inválida. Verifique a comunicação do leitor.");
        return;
      }

      const leituraValidada: RfidScan = { ...payload, epc, id_leitor: idLeitor };
      setUltimoLeitor(idLeitor);

      if (cadastroEmAndamentoRef.current) {
        toast.warning("Aguarde a conclusão do cadastro antes de realizar outra leitura.");
        return;
      }
      const leituraPendente = leituraAtualRef.current;
      // A mesma etiqueta lida de novo (ex.: saída feita no próprio leitor): só atualiza a situação.
      if (leituraPendente?.epc === leituraValidada.epc) {
        atualizarLeituraAtual(leituraValidada);
        void queryClient.invalidateQueries({ queryKey: ["rfid-situacao", epc] });
        return;
      }
      // Protege um cadastro que o usuário já começou a preencher.
      if (leituraPendente && formularioEmUsoRef.current) {
        toast.warning(`Termine ou limpe o cadastro da etiqueta ${leituraPendente.epc} antes de receber outra.`);
        return;
      }
      resetarFormulario();
      setSimulacaoAtiva(false);
      atualizarLeituraAtual(leituraValidada);
      // Efeito de pulso na UI
      setScanPulse(true);
      setTimeout(() => setScanPulse(false), 800);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [atualizarLeituraAtual, queryClient, resetarFormulario, user?.id]);

  const acompanharLeitor = useCallback((valor: string) => {
    const id = valor === "meu" ? null : Number(valor);
    setLeitorAcompanhado(valor);
    acompanhadoRef.current = id;
    if (id !== null) setUltimoLeitor(id);
    socketRef.current?.emit("rfid:acompanhar", id, (resposta?: { ok: boolean; erro?: string }) => {
      if (resposta && !resposta.ok) toast.error(resposta.erro ?? "Não foi possível acompanhar este leitor.");
    });
  }, []);

  const handleReconectar = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    setSocketStatus("connecting");
    socket.connect();
  }, []);

  const consultarManual = useMutation({
    mutationFn: consultarEpcAvulso,
    onSuccess: (etiqueta) => {
      // Uma leitura física recebida durante a consulta tem prioridade.
      if (leituraAtualRef.current || cadastroEmAndamentoRef.current) return;
      resetarFormulario();
      setEpcManual("");
      setSimulacaoAtiva(false);
      queryClient.setQueryData(["rfid-situacao", etiqueta.epc], etiqueta);
      atualizarLeituraAtual({
        epc: etiqueta.epc,
        ja_cadastrado: etiqueta.ja_cadastrado,
        pacote: etiqueta.pacote ? { id_pacote: etiqueta.pacote.id_pacote, status: etiqueta.pacote.status } : null,
        id_leitura: 0, id_leitor: null, rssi: null, data_hora: new Date().toISOString(),
      });
    },
    onError: (erro: unknown) => {
      const resposta = erro as { response?: { data?: { erro?: string } } };
      toast.error(resposta.response?.data?.erro ?? "Não foi possível consultar o código da etiqueta.");
    },
  });

  // ── Mutação de cadastro
  const mutation = useMutation({
    mutationFn: cadastrarEtiquetaRfid,
    onSuccess: (resultado) => {
      // Reseta formulário
      atualizarLeituraAtual(null);
      cadastroEmAndamentoRef.current = false;
      setSimulacaoAtiva(false);
      resetarFormulario();

      // Invalida caches relacionados para atualizar o Dashboard
      queryClient.invalidateQueries({ queryKey: ["pacotes"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["movimentacoes"] });
      queryClient.invalidateQueries({ queryKey: ["locais", "historico"] });
      queryClient.invalidateQueries({ queryKey: ["rfid-situacao"] });

      toast.success(`✅ Tag ${resultado.etiqueta.epc} cadastrada! Pacote #${resultado.pacote.id_pacote} criado.`);
    },
    onError: (err: unknown) => {
      const erro = err as { response?: { data?: { erro?: string } }; message?: string };
      const msg = erro.response?.data?.erro || erro.message || "Erro ao cadastrar etiqueta";
      toast.error(msg);
    },
    onSettled: () => {
      cadastroEmAndamentoRef.current = false;
    },
  });

  const handleSimularLeitura = useCallback(() => {
    if (cadastroEmAndamentoRef.current || leituraAtualRef.current) return;
    const agora = new Date().toISOString();
    resetarFormulario();
    setSimulacaoAtiva(true);
    atualizarLeituraAtual({
      epc: "TESTE000000000001",
      id_leitura: 0,
      data_hora: agora,
      id_leitor: 0,
      rssi: null,
      ja_cadastrado: false,
      pacote: null,
    });
    setScanPulse(true);
    window.setTimeout(() => setScanPulse(false), 800);
    toast.info("Leitura simulada apenas na tela. Nenhum dado foi enviado ao banco.");
  }, [atualizarLeituraAtual, resetarFormulario]);

  const quantidadeNumerica = Number(quantidade);
  const prazo = produtos.find((produto) => String(produto.id_produto) === produtoId)?.prazo_validade_dias;
  const quantidadeValida = Number.isInteger(quantidadeNumerica)
    && quantidadeNumerica >= 1 && quantidadeNumerica <= 2147483647;
  const validadeValida = /^\d{4}-\d{2}-\d{2}$/.test(validade) && !validade.startsWith("0000-");
  const podeConfirmar =
    !!leituraAtual && !simulacaoAtiva && novaTag && !mutation.isPending
    && produtos.some((produto) => String(produto.id_produto) === produtoId)
    && locais.some((local) => String(local.id_local) === localId)
    && quantidadeValida && validadeValida && (!!prazo || fabricacaoOpcionalValida(fabricacao, validade));

  const handleConfirmar = () => {
    if (!leituraAtual || !podeConfirmar || cadastroEmAndamentoRef.current) return;
    cadastroEmAndamentoRef.current = true;
    mutation.mutate({
      epc: leituraAtual.epc,
      id_produto: Number(produtoId),
      id_local: Number(localId),
      quantidade: quantidadeNumerica,
      ...(prazo ? { data_fabricacao: validade } : { data_validade: validade, ...(fabricacao ? { data_fabricacao: fabricacao } : {}) }),
    });
  };

  // ── Render ───────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      {/* Cabeçalho da operação */}
      <div className="flex flex-col gap-2 border-b border-border pb-5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
          <ScanLine className="h-4 w-4" />
          Operação de estoque
        </div>
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">
            Cadastro de Etiquetas RFID
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Revise os dados do leitor de mão ou capture uma etiqueta na leitura avulsa para registrar a entrada.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">

        <Tabs value={modo} onValueChange={setModo} className="min-w-0 space-y-4">
          <TabsList aria-label="Origem do cadastro RFID">
            <TabsTrigger value="leitor">Leitor de mão</TabsTrigger>
            <TabsTrigger value="avulsa">
              Leitura avulsa
              {(leituraAtual?.id_leitor ?? 0) > 0 && <Badge className="ml-2">Etiqueta recebida</Badge>}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="leitor" className="space-y-3">
            {user && <UsoLeitorPanel key={`uso-${user.id}`} idUsuario={user.id} podeGerenciar={role === "Admin" || role === "Gerente"} leitores={leitoresDisponiveis} />}
            {erroLocais && (
              <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
                <span>Não foi possível carregar os locais de armazenamento.</span>
                <Button type="button" size="sm" variant="outline" onClick={() => void recarregarLocais()}>Tentar novamente</Button>
              </div>
            )}
            {user && <CadastroLeitorPanel key={user.id} locais={locais} idUsuario={user.id} />}
          </TabsContent>
          <TabsContent value="avulsa" className="space-y-4">

          {/* Status da conexão WebSocket e simulador local de desenvolvimento */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
            <div className="flex min-w-0 flex-col items-start gap-2" role="status" aria-live="polite" aria-atomic="true">
              <div className="flex items-center gap-2">
                {socketStatus === "connected" ? (
                  <><Wifi className="w-4 h-4 text-emerald-500" /><span className="text-sm text-emerald-500 font-medium">Servidor conectado</span></>
                ) : socketStatus === "connecting" ? (
                  <><Loader2 className="w-4 h-4 text-amber-500 animate-spin" /><span className="text-sm text-amber-500 font-medium">Conectando ao servidor...</span></>
                ) : socketStatus === "reconnecting" ? (
                  <><Loader2 className="w-4 h-4 text-amber-500 animate-spin" /><span className="text-sm text-amber-500 font-medium">Conexão com o servidor perdida — tentando reconectar...</span></>
                ) : (
                  <><WifiOff className="w-4 h-4 text-destructive" /><span className="text-sm text-destructive font-medium">Sem conexão com o servidor</span></>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {statusLeitor?.online ? (
                  <><Wifi className="h-4 w-4 text-emerald-500" /><span className="text-sm font-medium text-emerald-500">Leitor #{statusLeitor.id_leitor} online</span></>
                ) : erroStatusLeitor ? (
                  <><WifiOff className="h-4 w-4 text-muted-foreground" /><span className="text-sm font-medium text-muted-foreground">Monitoramento do leitor indisponível</span></>
                ) : statusLeitor ? (
                  <><WifiOff className="h-4 w-4 text-muted-foreground" /><span className="text-sm font-medium text-muted-foreground">Leitor #{statusLeitor.id_leitor} sem sinal recente</span></>
                ) : carregandoLeitores ? (
                  <><Loader2 className="h-4 w-4 animate-spin text-amber-500" /><span className="text-sm font-medium text-amber-500">Verificando leitor RFID...</span></>
                ) : (
                  <><WifiOff className="h-4 w-4 text-muted-foreground" /><span className="text-sm font-medium text-muted-foreground">Nenhum leitor disponível</span></>
                )}
                {statusLeitor?.ultimo_sinal_em && (
                  <span className="text-xs text-muted-foreground">
                    Última comunicação: {new Date(statusLeitor.ultimo_sinal_em).toLocaleString("pt-BR")}
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {gestao ? (
                <div className="flex items-center gap-2">
                  <Label htmlFor="acompanhar-leitor" className="text-xs text-muted-foreground">Acompanhar</Label>
                  <Select value={leitorAcompanhado} onValueChange={acompanharLeitor}>
                    <SelectTrigger id="acompanhar-leitor" aria-label="Acompanhar leitor" className="h-8 w-[200px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="meu">Leitor associado a mim</SelectItem>
                      {leitoresDisponiveis.map((leitor) => (
                        <SelectItem key={leitor.id_leitor} value={String(leitor.id_leitor)}>
                          #{leitor.id_leitor} · {leitor.codigo_equipamento}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">Mostrando as leituras do leitor associado a você.</span>
              )}
              {socketStatus === "disconnected" && (
                <Button type="button" variant="outline" size="sm" onClick={handleReconectar}>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Tentar novamente
                </Button>
              )}
              {import.meta.env.DEV && (
                <Button type="button" variant="outline" size="sm" onClick={handleSimularLeitura} disabled={!!leituraAtual || mutation.isPending}>
                  <ScanLine className="w-4 h-4 mr-2" />
                  Simular leitura (teste)
                </Button>
              )}
            </div>
          </div>

          {/* Painel de leitura */}
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={`
              relative rounded-xl border bg-card p-5 transition-all duration-300 sm:p-6
              ${scanPulse ? "border-primary ring-2 ring-primary/30 shadow-lg shadow-primary/10" : "border-border"}
              ${leituraAtual && novaTag ? "border-primary/50" : ""}
              ${(situacao?.ja_cadastrado && !novaTag) || situacao?.envio_pendente ? "border-amber-500/50" : ""}
            `}
          >
            {/* Indicador animado de "aguardando" */}
            {!leituraAtual && (
              <div className="flex min-h-[220px] flex-col items-center justify-center gap-4 py-8">
                <div className="relative">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border border-primary/25 bg-primary/5">
                    <ScanLine className="h-7 w-7 text-primary/60" />
                  </div>
                  <span className="absolute inset-0 rounded-full border border-primary/20 animate-ping" />
                </div>
                <div className="space-y-1 text-center">
                  <p className="text-sm font-medium text-foreground">Aguardando etiqueta</p>
                  <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Com o leitor no menu de modos, aproxime a etiqueta. Etiquetas lidas em qualquer modo do leitor também aparecem aqui.
                  </p>
                </div>
                <form className="w-full max-w-sm space-y-2" onSubmit={(event) => {
                  event.preventDefault();
                  if (epcManual.trim() && !consultarManual.isPending) consultarManual.mutate(epcManual.trim());
                }}>
                  <Label htmlFor="epc-avulso">Ou informe o EPC ou UID</Label>
                  <div className="flex gap-2">
                    <Input id="epc-avulso" value={epcManual} onChange={(event) => setEpcManual(event.target.value)}
                      maxLength={95} autoComplete="off" placeholder="Ex. 04A1F00B" required />
                    <Button type="submit" variant="outline" disabled={!epcManual.trim() || consultarManual.isPending}>
                      {consultarManual.isPending ? "Consultando..." : "Consultar"}
                    </Button>
                  </div>
                </form>
              </div>
            )}

            {/* Leitura recebida */}
            {leituraAtual && (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Tag className="w-4 h-4 text-primary" />
                      <span className="text-xs text-muted-foreground uppercase tracking-widest">EPC Lido</span>
                    </div>
                    <p className="break-all font-mono text-xl font-bold tracking-wider text-foreground">
                      {leituraAtual.epc}
                    </p>
                  </div>
                  {situacao?.envio_pendente ? (
                    <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/30 shrink-0">
                      <Clock className="w-3 h-3 mr-1" />
                      Na fila do leitor
                    </Badge>
                  ) : reutilizacao ? (
                    <Badge className="bg-primary/15 text-primary border-primary/30 shrink-0">
                      <RefreshCw className="w-3 h-3 mr-1" />
                      Livre para reutilizar
                    </Badge>
                  ) : situacao?.ja_cadastrado ? (
                    <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/30 shrink-0">
                      <AlertTriangle className="w-3 h-3 mr-1" />
                      Já cadastrada
                    </Badge>
                  ) : novaTag ? (
                    <Badge className="bg-primary/15 text-primary border-primary/30 shrink-0">
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Nova tag
                    </Badge>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                  <span><Clock className="w-3 h-3 inline mr-1" />{new Date(leituraAtual.data_hora).toLocaleString("pt-BR")}</span>
                  {leituraAtual.rssi !== null && <span>RSSI: {leituraAtual.rssi} dBm</span>}
                  <span>{leituraAtual.id_leitor === null ? "Código informado manualmente" : `Leitor #${leituraAtual.id_leitor}`}</span>
                  {leituraAtual.origem && <span>{origemLeitura[leituraAtual.origem]}</span>}
                </div>

                {/* Situação da etiqueta e operações permitidas (saída, exclusão, restauração) */}
                {!simulacaoAtiva && (situacaoQuery.isPending || situacaoQuery.isError
                  || situacao?.ja_cadastrado || situacao?.envio_pendente) && (
                  <SituacaoEtiquetaPanel
                    situacao={situacao}
                    carregando={situacaoQuery.isPending}
                    erro={situacaoQuery.isError}
                    recarregar={() => void situacaoQuery.refetch()}
                    idLeitura={leituraAtual.id_leitura}
                    role={role}
                    onIrParaFila={() => setModo("leitor")}
                  />
                )}

                {/* Botão limpar */}
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground h-7 px-2 text-xs"
                  disabled={mutation.isPending}
                  onClick={() => { atualizarLeituraAtual(null); setSimulacaoAtiva(false); resetarFormulario(); }}
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Aguardar nova leitura
                </Button>
              </div>
            )}
          </div>

          {/* Formulário de associação — visível apenas com tag nova */}
          {leituraAtual && novaTag && (
            <div className="space-y-5 rounded-xl border border-border bg-card p-5 sm:p-6">
              <div className="space-y-1">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <PackagePlus className="h-4 w-4 text-primary" />
                  Associar ao Estoque
                </h3>
                <p className="pl-6 text-xs text-muted-foreground">
                  {reutilizacao
                    ? "A etiqueta será usada em um produto novo. O pacote anterior continua no histórico."
                    : "Defina onde esta etiqueta será registrada."}
                </p>
              </div>
              {simulacaoAtiva && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
                  Modo de simulação: você pode visualizar a leitura e testar a seleção de produto e lote, mas o cadastro fica bloqueado para não gravar dados de teste no banco.
                </div>
              )}

              {/* Select Produto */}
              <div className="space-y-2">
                <Label htmlFor="select-produto">Produto</Label>
                {erroProdutos ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                    <p className="text-sm text-destructive">Não foi possível carregar os produtos. Verifique a conexão e tente novamente.</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => recarregarProdutos()}>
                      <RefreshCw className="w-3 h-3 mr-2" />Tentar novamente
                    </Button>
                  </div>
                ) : (
                  <Select value={produtoId} onValueChange={(id) => { setProdutoId(id); setValidade(""); setFabricacao(""); }} disabled={isLoadingProdutos || produtos.length === 0 || mutation.isPending}>
                    <SelectTrigger id="select-produto" className="bg-input border-border">
                      {isLoadingProdutos
                        ? <span className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-3 h-3 animate-spin" />Carregando produtos...</span>
                        : <SelectValue placeholder={produtos.length ? "Selecione o produto..." : "Nenhum produto disponível"} />
                      }
                    </SelectTrigger>
                    <SelectContent>
                      {produtos.map((p) => (
                        <SelectItem key={p.id_produto} value={String(p.id_produto)}>
                          {p.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>


              <div className="space-y-2">
                <Label htmlFor="select-local">Lote de armazenamento</Label>
                {erroLocais ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                    <p className="text-sm text-destructive">Não foi possível carregar os locais.</p>
                    <Button type="button" variant="outline" size="sm" onClick={() => recarregarLocais()}>
                      <RefreshCw className="w-3 h-3 mr-2" />Tentar novamente
                    </Button>
                  </div>
                ) : (
                  <Select value={localId} onValueChange={setLocalId} disabled={isLoadingLocais || locais.length === 0 || mutation.isPending}>
                    <SelectTrigger id="select-local" className="bg-input border-border">
                      <SelectValue placeholder={isLoadingLocais ? "Carregando locais..." : locais.length ? "Selecione o local" : "Nenhum local ativo disponível"} />
                    </SelectTrigger>
                    <SelectContent>
                      {locais.map((local) => (
                        <SelectItem key={local.id_local} value={String(local.id_local)}>
                          {local.codigo} — {local.localizacao}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="quantidade-rfid">Quantidade de unidades</Label>
                  <Input id="quantidade-rfid" type="number" inputMode="numeric" min={1} max={2147483647} step={1} required value={quantidade} disabled={mutation.isPending} onChange={(event) => setQuantidade(event.target.value)} />
                </div>
                <DataCadastroRfid id="data-rfid" prazo={prazo} data={validade} onChange={setValidade}
                  fabricacao={fabricacao} onFabricacaoChange={setFabricacao} disabled={mutation.isPending} />
              </div>


              {/* Botão confirmar */}
              <Button
                className="w-full gap-2 h-11 text-base font-semibold"
                onClick={handleConfirmar}
                disabled={!podeConfirmar}
                id="btn-confirmar-cadastro"
              >
                {mutation.isPending ? (
                  <><Loader2 className="w-4 h-4 animate-spin" />Cadastrando...</>
                ) : simulacaoAtiva ? (
                  <>Simulação — gravação desativada</>
                ) : (
                  <><CheckCircle2 className="w-4 h-4" />Confirmar Cadastro</>
                )}
              </Button>
            </div>
          )}
          </TabsContent>
        </Tabs>

        {/* ── Col 3: Cadastros recentes ── */}
        <div className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5" aria-live="polite" aria-relevant="additions">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <History className="h-4 w-4 text-muted-foreground" />
              Meus cadastros recentes
            </h3>
            <Badge variant="secondary" className="shrink-0 tabular-nums">{historico.length}/20</Badge>
          </div>

          {carregandoHistorico ? (
            <p className="text-sm text-muted-foreground" role="status">Carregando seus cadastros...</p>
          ) : erroHistorico ? (
            <div className="space-y-2 text-sm" role="alert">
              <p>Não foi possível carregar seus cadastros.</p>
              <Button size="sm" variant="outline" onClick={() => void recarregarHistorico()}>Tentar novamente</Button>
            </div>
          ) : historico.length === 0 ? (
            <div className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
              <PackagePlus className="h-7 w-7 opacity-40" />
              <div className="space-y-1">
                <p className="font-medium text-foreground">Nenhum cadastro registrado por você</p>
                <p className="leading-relaxed">As etiquetas confirmadas aparecerão aqui.</p>
              </div>
            </div>
          ) : (
            <div className="max-h-[680px] space-y-2 overflow-y-auto pr-1">
              {historico.map((item) => {
                const validadeItem = item.data_validade ?? undefined;
                const dias = calcularDiasRestantes(validadeItem);
                const badge = getBadgeValidade(dias);
                // Sem a situação (resposta antiga), trata como no estoque.
                const situacaoItem = situacaoCadastro[item.situacao_pacote ?? "EM_ESTOQUE"] ?? situacaoCadastro.EM_ESTOQUE;
                const foraDoEstoque = item.situacao_pacote === "EXPEDIDO" || item.situacao_pacote === "EXCLUIDO";
                return (
                  <div
                    key={item.id_evento}
                    className={`border border-border rounded-lg bg-card p-3 space-y-1.5 ${foraDoEstoque ? "opacity-70" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground truncate">
                        {item.epc}
                      </span>
                      <Badge variant="outline" className={`text-[10px] shrink-0 ${situacaoItem.cls}`}>
                        {situacaoItem.icone}
                        {situacaoItem.label}
                      </Badge>
                    </div>
                    <p className="text-sm font-medium leading-tight">{item.produto} · {item.quantidade} un.</p>
                    {item.lote_fabricacao && <p className="text-xs text-muted-foreground">Lote de fabricação {item.lote_fabricacao}</p>}
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">{[item.codigo_local, item.localizacao].filter(Boolean).join(" — ") || "—"}</span>
                      {!foraDoEstoque && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {foraDoEstoque ? `Cadastrado em ${new Date(item.data_hora).toLocaleString("pt-BR")}`
                        : `Validade ${formatarData(validadeItem)} · ${new Date(item.data_hora).toLocaleString("pt-BR")}`}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
